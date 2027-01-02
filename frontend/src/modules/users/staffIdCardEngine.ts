import JsBarcode from 'jsbarcode'
import { supabase } from '@/services/supabase'
import {
  PRIVATE_ASSETS_BUCKET,
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  signPrivateAssets,
} from '@/modules/exams/printBranding'
import { ID_CARD_LAYOUT } from '@/modules/front-office/tempIdHelpers'
import { normalizeStaffCategory, type StaffCategoryCode } from './staffPinHelpers'

export interface StaffIdCardPayload {
  id: string
  employee_code: string
  full_name: string
  designation: string
  staff_category?: string | null
  department_label?: string | null
  branch_label?: string | null
  photo_url?: string | null
  phone?: string | null
}

export interface StaffIdCardGroupBatch {
  id: string
  category: StaffCategoryCode
  unit_code: string
  cards: StaffIdCardPayload[]
  pageCount: number
}

export interface StaffIdCardSheetPage {
  sheetLabel: string | null
  pageInGroup: number
  totalPagesInGroup: number
  cards: StaffIdCardPayload[]
}

export const STAFF_ID_CATEGORY_THEME: Record<
  StaffCategoryCode,
  { badge: string; bannerBg: string; railBg: string; sortRank: number }
> = {
  TEACHING: { badge: 'FACULTY', bannerBg: '#17A2B8', railBg: '#D9534F', sortRank: 1 },
  TECHNICAL_LAB: { badge: 'TECH / LAB', bannerBg: '#0D9488', railBg: '#0F766E', sortRank: 2 },
  ADMINISTRATIVE: { badge: 'ADMIN / OFFICE', bannerBg: '#B45309', railBg: '#D97706', sortRank: 3 },
  NON_TEACHING: { badge: 'SUPPORT STAFF', bannerBg: '#475569', railBg: '#64748B', sortRank: 4 },
}

export function normalizeStaffUnitLabel(card: Pick<StaffIdCardPayload, 'branch_label' | 'department_label'>): string {
  const clean = String(card.branch_label || card.department_label || '').trim().toUpperCase()
  return clean || 'GENERAL'
}

export function sortStaffIdCards(cards: StaffIdCardPayload[]): StaffIdCardPayload[] {
  return [...cards].sort((a, b) => {
    const catA = normalizeStaffCategory(a.staff_category, a.designation)
    const catB = normalizeStaffCategory(b.staff_category, b.designation)
    const rankDiff = STAFF_ID_CATEGORY_THEME[catA].sortRank - STAFF_ID_CATEGORY_THEME[catB].sortRank
    if (rankDiff !== 0) return rankDiff

    const unitA = normalizeStaffUnitLabel(a)
    const unitB = normalizeStaffUnitLabel(b)
    if (unitA !== unitB) return unitA.localeCompare(unitB, undefined, { numeric: true })

    return (a.employee_code || '').localeCompare(b.employee_code || '', undefined, { numeric: true })
  })
}

export function groupStaffIdCards(cards: StaffIdCardPayload[]): StaffIdCardGroupBatch[] {
  const sorted = sortStaffIdCards(cards)
  const buckets = new Map<string, StaffIdCardGroupBatch>()

  for (const card of sorted) {
    const cat = normalizeStaffCategory(card.staff_category, card.designation)
    const unit = normalizeStaffUnitLabel(card)
    const key = `${cat}::${unit}`
    let batch = buckets.get(key)
    if (!batch) {
      batch = {
        id: key,
        category: cat,
        unit_code: unit,
        cards: [],
        pageCount: 0,
      }
      buckets.set(key, batch)
    }
    batch.cards.push(card)
  }

  for (const b of buckets.values()) {
    b.pageCount = Math.ceil(b.cards.length / ID_CARD_LAYOUT.cardsPerPage)
  }

  return Array.from(buckets.values())
}

export function paginateStaffIdCardsForA4(
  cards: StaffIdCardPayload[],
  options?: { splitByGroup?: boolean }
): StaffIdCardSheetPage[] {
  const sorted = sortStaffIdCards(cards)
  if (sorted.length === 0) return []

  const perPage = ID_CARD_LAYOUT.cardsPerPage
  const pages: StaffIdCardSheetPage[] = []

  if (options?.splitByGroup) {
    const batches = groupStaffIdCards(sorted)
    for (const batch of batches) {
      const total = Math.ceil(batch.cards.length / perPage)
      const catLabel = STAFF_ID_CATEGORY_THEME[batch.category].badge
      for (let i = 0; i < batch.cards.length; i += perPage) {
        pages.push({
          sheetLabel: `${catLabel} · ${batch.unit_code}`,
          pageInGroup: Math.floor(i / perPage) + 1,
          totalPagesInGroup: total,
          cards: batch.cards.slice(i, i + perPage),
        })
      }
    }
    return pages
  }

  const total = Math.ceil(sorted.length / perPage)
  for (let i = 0; i < sorted.length; i += perPage) {
    pages.push({
      sheetLabel: null,
      pageInGroup: Math.floor(i / perPage) + 1,
      totalPagesInGroup: total,
      cards: sorted.slice(i, i + perPage),
    })
  }
  return pages
}

export function buildStaffIdDocumentTitle(params: {
  categoryFilter: string
  deptFilter: string
  count: number
  singleCode?: string | null
}): string {
  if (params.singleCode) {
    return `Staff_ID_${params.singleCode.replace(/[^A-Za-z0-9_-]+/g, '_')}`
  }
  const parts = ['Staff_ID_Cards']
  if (params.categoryFilter !== 'ALL') parts.push(params.categoryFilter)
  if (params.deptFilter !== 'ALL') parts.push(params.deptFilter)
  parts.push(String(params.count))
  return parts.join('_').replace(/[^A-Za-z0-9_-]+/g, '_')
}

function buildCode128SvgMarkup(value: string): string {
  const clean = value.trim().toUpperCase() || 'STAFF'
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  try {
    JsBarcode(svg, clean, {
      format: 'CODE128',
      width: 1.5,
      height: 36,
      displayValue: false,
      margin: 1,
      background: '#ffffff',
      lineColor: '#000000',
    })
  } catch {
    return ''
  }
  return svg.outerHTML
}

export type PhotoUrlMap = Map<string, string>

export async function signStaffPhotosWithFallback(
  institutionId: string,
  items: Array<{ id: string; employee_code: string; photo_url?: string | null }>,
  expiresInSeconds = 300
): Promise<PhotoUrlMap> {
  const resolved = new Map<string, string>()
  const primaryPaths: string[] = []
  const needsFallback: Array<{ id: string; employee_code: string }> = []

  for (const item of items) {
    if (item.photo_url?.trim()) primaryPaths.push(item.photo_url.trim())
  }

  const primarySigned = await signPrivateAssets(primaryPaths, expiresInSeconds)
  for (const item of items) {
    const p = item.photo_url?.trim()
    const url = p ? primarySigned.get(p) : undefined
    if (url) {
      resolved.set(item.id, url)
    } else {
      needsFallback.push({ id: item.id, employee_code: item.employee_code })
    }
  }

  if (needsFallback.length === 0) return resolved

  const fileIndex = new Map<string, string>()
  const folder = `${institutionId}/staff`
  let offset = 0
  const limit = 1000
  while (true) {
    const { data: files, error } = await supabase.storage
      .from(PRIVATE_ASSETS_BUCKET)
      .list(folder, { limit, offset })
    if (error || !files || files.length === 0) break
    for (const f of files) {
      if (!f.name || f.name === '.emptyFolderPlaceholder') continue
      const stem = f.name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()
      if (stem && !fileIndex.has(stem)) {
        fileIndex.set(stem, `${folder}/${f.name}`)
      }
    }
    if (files.length < limit) break
    offset += limit
  }

  const fallbackPathById = new Map<string, string>()
  for (const item of needsFallback) {
    const stem = item.employee_code.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
    const path = stem ? fileIndex.get(stem) : undefined
    if (path) fallbackPathById.set(item.id, path)
  }

  if (fallbackPathById.size > 0) {
    const signedFallback = await signPrivateAssets(Array.from(fallbackPathById.values()), expiresInSeconds)
    for (const [id, path] of fallbackPathById.entries()) {
      const url = signedFallback.get(path)
      if (url) resolved.set(id, url)
    }
  }

  return resolved
}

export async function printStaffIdCardsGrid(params: {
  institutionId: string
  cards: StaffIdCardPayload[]
  splitByGroup: boolean
  includeSignature: boolean
  signatoryLabel: string
  footerDomain: string
  validityLabel?: string
  titleOverride?: string
  categoryFilter?: string
  deptFilter?: string
}): Promise<void> {
  const {
    institutionId,
    cards,
    splitByGroup,
    includeSignature,
    signatoryLabel,
    footerDomain,
    validityLabel,
  } = params
  if (cards.length === 0) return

  const branding = await fetchInstitutionBranding(institutionId)
  const [sigMap, photoMap] = await Promise.all([
    includeSignature && branding.principal_signature_path
      ? signPrivateAssets([branding.principal_signature_path], 300)
      : Promise.resolve(new Map<string, string>()),
    signStaffPhotosWithFallback(institutionId, cards, 300),
  ])

  const principalSigUrl =
    includeSignature && branding.principal_signature_path
      ? (sigMap.get(branding.principal_signature_path) ?? null)
      : null

  const groups = groupStaffIdCards(cards)
  const sheetPages = paginateStaffIdCardsForA4(cards, {
    splitByGroup: splitByGroup && groups.length > 1,
  })

  const instTitle = branding.name || branding.short_name || 'Institution'
  const instSub =
    branding.header_subtitle || branding.university_affiliation || 'Autonomous Institution'
  const cleanSigLabel = signatoryLabel.trim() || 'Principal'
  const footerBase = footerDomain.trim() || branding.name
  const footerText = validityLabel?.trim()
    ? `${footerBase} · ${validityLabel.trim()}`
    : footerBase

  const pagesHtml = sheetPages
    .map((pg) => {
      const cardsHtml = pg.cards
        .map((c) => {
          const cat = normalizeStaffCategory(c.staff_category, c.designation)
          const theme = STAFF_ID_CATEGORY_THEME[cat]
          const photoUrl = photoMap.get(c.id)
          const barcodeSvg = buildCode128SvgMarkup(c.employee_code)
          const displayName = c.full_name.toUpperCase().slice(0, 26)
          const unit = normalizeStaffUnitLabel(c)
          const desigLine = `${c.designation.toUpperCase().slice(0, 22)} · ${unit}`

          return `<div class="id-card">
            <div class="id-top">
              ${branding.left_logo_url ? `<img src="${escapeHtml(branding.left_logo_url)}" class="id-logo" alt="" />` : ''}
              <div class="id-inst">
                <div class="id-inst-name">${escapeHtml(instTitle)}</div>
                <div class="id-inst-sub">${escapeHtml(instSub)}</div>
              </div>
            </div>
            <div class="id-mid">
              <div class="id-photo-box">
                ${
                  photoUrl
                    ? `<img src="${escapeHtml(photoUrl)}" class="id-photo" alt="" />`
                    : `<div class="id-photo-empty">PHOTO</div>`
                }
              </div>
              <div class="id-barcode-strip" style="background:${theme.railBg}">
                <div class="id-barcode-inner">
                  <div class="id-barcode-rot">${barcodeSvg}</div>
                </div>
              </div>
            </div>
            <div class="id-banner" style="background:${theme.bannerBg}">
              <div class="id-name">${escapeHtml(displayName)}</div>
              <div class="id-desig">${escapeHtml(desigLine)}</div>
              <div class="id-meta">ID: ${escapeHtml(c.employee_code)} &nbsp;|&nbsp; ${escapeHtml(theme.badge)}</div>
            </div>
            <div class="id-sig-box">
              ${
                principalSigUrl
                  ? `<img src="${escapeHtml(principalSigUrl)}" class="id-sig-img" alt="" />`
                  : '<div class="id-sig-spacer"></div>'
              }
              <div class="id-sig-lbl">${escapeHtml(cleanSigLabel)}</div>
            </div>
            <div class="id-footer">${escapeHtml(footerText)}</div>
          </div>`
        })
        .join('')

      const sheetHdrHtml = pg.sheetLabel
        ? `<div class="sheet-hdr"><span>STAFF ID · ${escapeHtml(pg.sheetLabel)}</span><span>Sheet ${pg.pageInGroup} of ${pg.totalPagesInGroup} · ${pg.cards.length} ID(s)</span></div>`
        : ''

      return `<section class="page">${sheetHdrHtml}<div class="id-grid">${cardsHtml}</div></section>`
    })
    .join('')

  const docTitle =
    params.titleOverride ||
    buildStaffIdDocumentTitle({
      categoryFilter: params.categoryFilter ?? 'ALL',
      deptFilter: params.deptFilter ?? 'ALL',
      count: cards.length,
      singleCode: cards.length === 1 ? cards[0].employee_code : null,
    })

  openBrandedPrintWindow({
    title: docTitle,
    landscape: false,
    branding,
    watermarkMode: 'per-page',
    extraCss: `
      @page { size: A4 portrait; margin: ${ID_CARD_LAYOUT.pageMarginYMm}mm ${ID_CARD_LAYOUT.pageMarginXMm}mm; }
      .page { width: 100%; }
      .sheet-hdr { display: flex; justify-content: space-between; align-items: center; height: ${ID_CARD_LAYOUT.sheetHeaderMm}mm; padding: 0 19mm; font-size: 6.5pt; font-weight: 700; color: #475569; letter-spacing: 0.2px; }
      .id-grid { display: grid; grid-template-columns: repeat(${ID_CARD_LAYOUT.cols}, ${ID_CARD_LAYOUT.cardWidthMm}mm); grid-auto-rows: ${ID_CARD_LAYOUT.cardHeightMm}mm; column-gap: ${ID_CARD_LAYOUT.colGapMm}mm; row-gap: ${ID_CARD_LAYOUT.rowGapMm}mm; justify-content: center; align-content: start; }
      .id-card { width: ${ID_CARD_LAYOUT.cardWidthMm}mm; height: ${ID_CARD_LAYOUT.cardHeightMm}mm; background: #19233A; color: #fff; border-radius: 1.5px; padding: 1.8mm; display: flex; flex-direction: column; overflow: hidden; border: 0.25mm solid #0f172a; }
      .id-top { display: flex; align-items: center; gap: 1.6mm; height: 8.2mm; border-bottom: 0.35mm solid rgba(255,255,255,0.85); padding-bottom: 1.1mm; flex-shrink: 0; }
      .id-logo { width: 6.8mm; height: 6.8mm; object-fit: contain; background: #fff; border-radius: 1px; padding: 0.35mm; flex-shrink: 0; }
      .id-inst { flex: 1; min-width: 0; }
      .id-inst-name { font-size: 5.5pt; font-weight: 800; text-transform: uppercase; line-height: 1.12; letter-spacing: 0.1px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
      .id-inst-sub { font-size: 4.4pt; font-weight: 600; opacity: 0.9; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 0.3mm; }
      .id-mid { display: flex; gap: 1.4mm; height: 32.4mm; margin-top: 1.0mm; flex-shrink: 0; }
      .id-photo-box { flex: 1; height: 100%; background: #e2e8f0; overflow: hidden; display: flex; align-items: center; justify-content: center; }
      .id-photo { width: 100%; height: 100%; object-fit: cover; object-position: top center; display: block; }
      .id-photo-empty { font-size: 6.5pt; font-weight: 700; color: #64748b; }
      .id-barcode-strip { width: 10.2mm; height: 100%; padding: 1mm; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
      .id-barcode-inner { width: 100%; height: 100%; background: #fff; display: flex; align-items: center; justify-content: center; overflow: hidden; }
      .id-barcode-rot { transform: rotate(90deg); width: 30mm; height: 7.4mm; display: flex; align-items: center; justify-content: center; }
      .id-barcode-rot svg { width: 30mm; height: 7.4mm; display: block; }
      .id-banner { padding: 1.2mm 1.8mm; height: 10.0mm; margin-top: 0.8mm; display: flex; flex-direction: column; justify-content: center; flex-shrink: 0; }
      .id-name { font-size: 6.0pt; font-weight: 800; line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; letter-spacing: 0.1px; }
      .id-desig { font-size: 4.5pt; font-weight: 600; opacity: 0.95; margin-top: 0.35mm; line-height: 1.05; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .id-meta { font-size: 4.9pt; font-weight: 800; margin-top: 0.45mm; line-height: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .id-sig-box { background: #fff; color: #111; margin: 1.0mm auto 0; width: 24mm; height: 8.2mm; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; padding: 0.4mm 1mm 0.5mm; flex-shrink: 0; }
      .id-sig-img { max-height: 5.2mm; max-width: 21mm; object-fit: contain; margin-bottom: 0.25mm; display: block; }
      .id-sig-spacer { height: 5.0mm; }
      .id-sig-lbl { font-size: 5pt; font-weight: 800; line-height: 1; color: #0f172a; }
      .id-footer { text-align: center; font-size: 4.6pt; font-weight: 600; opacity: 0.92; margin-top: 0.5mm; line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    `,
    bodyHtml: pagesHtml,
  })
}
