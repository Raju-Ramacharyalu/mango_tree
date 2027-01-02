import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import Papa from 'papaparse'
import JsBarcode from 'jsbarcode'
import { CheckCircle2, CreditCard, Layers, PenLine, Printer, Save, Search, Upload, X } from 'lucide-react'
import { supabase } from '@/services/supabase'
import {
  PRIVATE_ASSETS_BUCKET,
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  signPrivateAssets,
  signStudentPhotosWithFallback,
} from '@/modules/exams/printBranding'
import type { StudentFrontOfficeRecord } from '@/types/frontOffice'
import { useInstitutionPolicy } from '@/services/institutionPolicy'
import {
  ID_CARD_LAYOUT,
  buildIdBatchDocumentTitle,
  groupIdCardsByBranchSection,
  normalizeSectionLabel,
  paginateIdCardsForA4,
  sortIdCardsForDistribution,
  type IdCardPayload,
} from './tempIdHelpers'

interface Props {
  institutionId: string
  students: StudentFrontOfficeRecord[]
  programs: Array<{ id: string; code: string; name: string }>
}

function buildCode128SvgMarkup(value: string): string {
  const clean = value.trim().toUpperCase() || '0000'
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

export function TempIdEngineTab({ institutionId, students, programs }: Props) {
  const queryClient = useQueryClient()
  const csvRef = useRef<HTMLInputElement | null>(null)
  const sigRef = useRef<HTMLInputElement | null>(null)

  const [branchFilter, setBranchFilter] = useState('ALL')
  const [semFilter, setSemFilter] = useState('ALL')
  const [sectionFilter, setSectionFilter] = useState('ALL')
  const [searchQuery, setSearchQuery] = useState('')
  const [splitPagesBySection, setSplitPagesBySection] = useState(true)

  const { data: instPolicy } = useInstitutionPolicy(institutionId)
  const [footerDomain, setFooterDomain] = useState('')

  // Digital Signature state
  const [includeSignature, setIncludeSignature] = useState(true)
  const [signatoryLabel, setSignatoryLabel] = useState('Principal')
  const [customSigDataUrl, setCustomSigDataUrl] = useState<string | null>(null)
  const [customSigFile, setCustomSigFile] = useState<File | null>(null)
  const [savingDefaultSig, setSavingDefaultSig] = useState(false)
  const [sigNotice, setSigNotice] = useState<string | null>(null)

  const [csvBatch, setCsvBatch] = useState<IdCardPayload[] | null>(null)
  const [isPrinting, setIsPrinting] = useState(false)

  useEffect(() => {
    if (instPolicy?.website_domain && !footerDomain) {
      setFooterDomain(instPolicy.website_domain)
    }
  }, [instPolicy?.website_domain, footerDomain])

  // Preload saved Principal signature preview from institution branding
  const { data: savedSigInfo } = useQuery({
    queryKey: ['temp_id_principal_sig', institutionId],
    enabled: Boolean(institutionId),
    staleTime: 60_000,
    queryFn: async () => {
      const branding = await fetchInstitutionBranding(institutionId)
      if (!branding.principal_signature_path) {
        return { path: null as string | null, url: null as string | null }
      }
      const signed = await signPrivateAssets([branding.principal_signature_path], 600)
      return {
        path: branding.principal_signature_path,
        url: signed.get(branding.principal_signature_path) ?? null,
      }
    },
  })

  const effectiveSigPreviewUrl = includeSignature ? (customSigDataUrl || savedSigInfo?.url || null) : null

  const studentByUsn = useMemo(() => {
    const map = new Map<string, StudentFrontOfficeRecord>()
    for (const s of students) {
      map.set(s.registration_number.trim().toUpperCase(), s)
    }
    return map
  }, [students])

  // Dynamic section options scoped to the chosen Branch + Semester
  const sectionOptions = useMemo(() => {
    const set = new Set<string>()
    for (const s of students) {
      if (branchFilter !== 'ALL' && s.program_code !== branchFilter) continue
      if (semFilter !== 'ALL' && String(s.current_sem) !== semFilter) continue
      set.add(normalizeSectionLabel(s.section_name))
    }
    return Array.from(set).sort((a, b) => {
      if (a === 'UNASSIGNED') return 1
      if (b === 'UNASSIGNED') return -1
      return a.localeCompare(b, undefined, { numeric: true })
    })
  }, [students, branchFilter, semFilter])

  useEffect(() => {
    if (sectionFilter !== 'ALL' && !sectionOptions.includes(sectionFilter)) {
      setSectionFilter('ALL')
    }
  }, [sectionFilter, sectionOptions])

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return students.filter((s) => {
      if (branchFilter !== 'ALL' && s.program_code !== branchFilter) return false
      if (semFilter !== 'ALL' && String(s.current_sem) !== semFilter) return false
      if (sectionFilter !== 'ALL' && normalizeSectionLabel(s.section_name) !== sectionFilter) return false
      if (q) {
        const hay = `${s.registration_number} ${s.full_name} ${s.program_code} ${s.section_name ?? ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [students, branchFilter, semFilter, sectionFilter, searchQuery])

  const handleCsvUpload = (file: File) => {
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (parsed) => {
        const out: IdCardPayload[] = []
        for (const row of parsed.data) {
          const usn = (row.usn || row.USN || '').trim().toUpperCase()
          const name = (row.full_name || row.Full_Name || row.name || '').trim()
          const sem = Number(row.current_sem || row.sem || 1) || 1
          if (!usn || !name) continue
          const dbMatch = studentByUsn.get(usn)
          const secRaw = row.section || row.Section || row.section_name || dbMatch?.section_name || null
          out.push({
            key: dbMatch?.id ?? usn,
            usn,
            admission_number: dbMatch?.admission_number ?? null,
            full_name: name,
            sem,
            program_code: dbMatch?.program_code ?? (row.branch || row.Branch || 'GEN').trim().toUpperCase(),
            section_name: secRaw ? secRaw.trim().toUpperCase() : null,
            photo_url: dbMatch?.photo_url ?? null,
          })
        }
        setCsvBatch(out)
      },
    })
  }

  const handleSignatureUpload = (file: File) => {
    setSigNotice(null)
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCustomSigDataUrl(reader.result)
        setCustomSigFile(file)
        setIncludeSignature(true)
        setSigNotice(`Loaded "${file.name}" for ID card printing.`)
      }
    }
    reader.readAsDataURL(file)
  }

  const handleSaveSignatureAsDefault = async () => {
    if (!customSigFile) return
    setSavingDefaultSig(true)
    setSigNotice(null)
    try {
      const ext = (customSigFile.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png'
      const storagePath = `${institutionId}/signatures/principal_signature.${ext}`
      const { error: upErr } = await supabase.storage
        .from(PRIVATE_ASSETS_BUCKET)
        .upload(storagePath, customSigFile, { upsert: true, contentType: customSigFile.type || 'image/png' })
      if (upErr) throw upErr

      const { data: existingSetting } = await supabase
        .from('institution_settings')
        .select('setting_value')
        .eq('institution_id', institutionId)
        .eq('setting_key', 'exam_signatures')
        .maybeSingle()

      const prevObj =
        existingSetting?.setting_value && typeof existingSetting.setting_value === 'object'
          ? (existingSetting.setting_value as Record<string, unknown>)
          : {}
      const nextVal = { ...prevObj, principal_signature_path: storagePath }

      const { error: setErr } = await supabase
        .from('institution_settings')
        .upsert(
          { institution_id: institutionId, setting_key: 'exam_signatures', setting_value: nextVal },
          { onConflict: 'institution_id,setting_key' }
        )
      if (setErr) throw setErr

      setCustomSigFile(null)
      setCustomSigDataUrl(null)
      await queryClient.invalidateQueries({ queryKey: ['temp_id_principal_sig', institutionId] })
      setSigNotice('Saved as institutional default Principal signature.')
    } catch (err) {
      setSigNotice(
        err instanceof Error
          ? `Could not save as institution default (${err.message}). Your uploaded signature is still active for this print session.`
          : 'Could not save default; uploaded signature remains active for this print session.'
      )
    } finally {
      setSavingDefaultSig(false)
    }
  }

  const activeDeck: IdCardPayload[] = useMemo(() => {
    const raw = csvBatch
      ? csvBatch
      : filteredStudents.map((s) => ({
          key: s.id,
          usn: s.registration_number,
          admission_number: s.admission_number,
          full_name: s.full_name,
          sem: s.current_sem,
          program_code: s.program_code,
          section_name: s.section_name,
          photo_url: s.photo_url,
        }))
    return sortIdCardsForDistribution(raw)
  }, [csvBatch, filteredStudents])

  const sectionBatches = useMemo(() => groupIdCardsByBranchSection(activeDeck), [activeDeck])

  const totalPagesEstimate = useMemo(
    () =>
      paginateIdCardsForA4(activeDeck, {
        splitBySection: splitPagesBySection && sectionBatches.length > 1,
      }).length,
    [activeDeck, splitPagesBySection, sectionBatches.length]
  )

  const printCardsGrid = async (
    cards: IdCardPayload[],
    meta?: { titleOverride?: string; splitBySection?: boolean }
  ) => {
    if (cards.length === 0) return
    setIsPrinting(true)
    try {
      const branding = await fetchInstitutionBranding(institutionId)
      const [sigMap, photoMap] = await Promise.all([
        includeSignature && !customSigDataUrl
          ? signPrivateAssets([branding.principal_signature_path])
          : Promise.resolve(new Map<string, string>()),
        signStudentPhotosWithFallback(
          institutionId,
          cards.map((c) => ({
            key: c.key,
            photo_url: c.photo_url,
            registration_number: c.usn,
            admission_number: c.admission_number,
          }))
        ),
      ])

      const principalSigUrl = !includeSignature
        ? null
        : customSigDataUrl ||
          (branding.principal_signature_path ? (sigMap.get(branding.principal_signature_path) ?? null) : null)

      const shouldSplit =
        meta?.splitBySection !== undefined ? meta.splitBySection : splitPagesBySection && sectionBatches.length > 1
      const sheetPages = paginateIdCardsForA4(cards, { splitBySection: shouldSplit })

      const instTitle = branding.name || branding.short_name || 'Institution'
      const instSub =
        branding.header_subtitle || branding.university_affiliation || 'Autonomous Institution'
      const cleanSigLabel = signatoryLabel.trim() || 'Principal'
      const footerText = footerDomain.trim() || branding.name

      const pagesHtml = sheetPages
        .map((pg) => {
          const cardsHtml = pg.cards
            .map((c) => {
              const photoUrl = photoMap.get(c.key)
              const barcodeSvg = buildCode128SvgMarkup(c.usn)
              const displayName = c.full_name.toUpperCase().slice(0, 24)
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
                  <div class="id-barcode-strip">
                    <div class="id-barcode-inner">
                      <div class="id-barcode-rot">${barcodeSvg}</div>
                    </div>
                  </div>
                </div>
                <div class="id-banner">
                  <div class="id-name">${escapeHtml(displayName)}</div>
                  <div class="id-meta">ID: ${escapeHtml(c.usn)} &nbsp;|&nbsp; SEM: ${c.sem}</div>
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
            ? `<div class="sheet-hdr"><span>${escapeHtml(pg.sheetLabel)}</span><span>Sheet ${pg.pageInGroup} of ${pg.totalPagesInGroup} · ${pg.cards.length} ID(s)</span></div>`
            : ''

          return `<section class="page">${sheetHdrHtml}<div class="id-grid">${cardsHtml}</div></section>`
        })
        .join('')

      const docTitle =
        meta?.titleOverride ||
        buildIdBatchDocumentTitle({
          branchFilter,
          semFilter,
          sectionFilter,
          count: cards.length,
          singleUsn: cards.length === 1 ? cards[0].usn : null,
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
          .id-mid { display: flex; gap: 1.4mm; height: 34.4mm; margin-top: 1.1mm; flex-shrink: 0; }
          .id-photo-box { flex: 1; height: 100%; background: #e2e8f0; overflow: hidden; display: flex; align-items: center; justify-content: center; }
          .id-photo { width: 100%; height: 100%; object-fit: cover; object-position: top center; display: block; }
          .id-photo-empty { font-size: 6.5pt; font-weight: 700; color: #64748b; }
          .id-barcode-strip { width: 10.2mm; height: 100%; background: #D9534F; padding: 1mm; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
          .id-barcode-inner { width: 100%; height: 100%; background: #fff; display: flex; align-items: center; justify-content: center; overflow: hidden; }
          .id-barcode-rot { transform: rotate(90deg); width: 32mm; height: 7.4mm; display: flex; align-items: center; justify-content: center; }
          .id-barcode-rot svg { width: 32mm; height: 7.4mm; display: block; }
          .id-banner { background: #17A2B8; padding: 1.5mm 2mm; height: 8.2mm; display: flex; flex-direction: column; justify-content: center; flex-shrink: 0; }
          .id-name { font-size: 6.3pt; font-weight: 800; line-height: 1.12; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; letter-spacing: 0.1px; }
          .id-meta { font-size: 5.1pt; font-weight: 700; margin-top: 0.5mm; line-height: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
          .id-sig-box { background: #fff; color: #111; margin: 1.1mm auto 0; width: 24mm; height: 8.4mm; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; padding: 0.4mm 1mm 0.5mm; flex-shrink: 0; }
          .id-sig-img { max-height: 5.4mm; max-width: 21mm; object-fit: contain; margin-bottom: 0.25mm; display: block; }
          .id-sig-spacer { height: 5.2mm; }
          .id-sig-lbl { font-size: 5pt; font-weight: 800; line-height: 1; color: #0f172a; }
          .id-footer { text-align: center; font-size: 4.8pt; font-weight: 600; opacity: 0.92; margin-top: 0.6mm; line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        `,
        bodyHtml: pagesHtml,
      })
    } finally {
      setIsPrinting(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-indigo-600" />
              Branded A4 3×4 Barcode Temp ID Card Engine (12 Portrait Cards / Page)
            </h2>
            <p className="text-xs text-slate-500">
              True 12:17 portrait cards (48×68mm, zero face stretch), vertical Code128 barcode, Principal digital
              signature, and Branch / Section distribution batches.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={csvRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) handleCsvUpload(f)
                e.target.value = ''
              }}
            />
            <button
              type="button"
              onClick={() => csvRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload CSV (usn, full_name, current_sem, section)
            </button>
            {csvBatch && (
              <button
                type="button"
                onClick={() => setCsvBatch(null)}
                className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800"
              >
                Clear CSV ({csvBatch.length})
              </button>
            )}
            <button
              type="button"
              disabled={isPrinting || activeDeck.length === 0}
              onClick={() => void printCardsGrid(activeDeck)}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
            >
              <Printer className="h-3.5 w-3.5" />
              {isPrinting
                ? 'Signing Photos...'
                : `Print / Save PDF (${activeDeck.length} Cards · ${totalPagesEstimate} A4 ${totalPagesEstimate === 1 ? 'Page' : 'Pages'})`}
            </button>
          </div>
        </div>

        {/* Branch, Semester, Section & Search Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 pt-2 border-t border-slate-100">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              placeholder="Search USN, name, section..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-md border border-slate-300 pl-8 pr-2.5 py-1.5 text-xs"
            />
          </div>
          <select
            aria-label="Filter by Branch"
            value={branchFilter}
            onChange={(e) => {
              setBranchFilter(e.target.value)
              setSectionFilter('ALL')
            }}
            className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
          >
            <option value="ALL">All Branches</option>
            {programs.map((p) => (
              <option key={p.id} value={p.code}>
                {p.code} — {p.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by Semester"
            value={semFilter}
            onChange={(e) => setSemFilter(e.target.value)}
            className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
          >
            <option value="ALL">All Semesters</option>
            {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
              <option key={n} value={String(n)}>
                Semester {n}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by Section"
            value={sectionFilter}
            onChange={(e) => setSectionFilter(e.target.value)}
            className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
          >
            <option value="ALL">All Sections ({sectionOptions.length})</option>
            {sectionOptions.map((sec) => (
              <option key={sec} value={sec}>
                {sec === 'UNASSIGNED' ? 'Unassigned Section' : `Section ${sec}`}
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Card Footer Website"
            value={footerDomain}
            onChange={(e) => setFooterDomain(e.target.value)}
            className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
          />
        </div>

        {/* Digital Signature Controls */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSignature}
                onChange={(e) => setIncludeSignature(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              <PenLine className="h-3.5 w-3.5 text-indigo-600" />
              Include Digital Signature
            </label>

            <div className="flex items-center gap-1.5">
              <span className="text-slate-500">Label:</span>
              <input
                type="text"
                value={signatoryLabel}
                onChange={(e) => setSignatoryLabel(e.target.value)}
                placeholder="Principal"
                className="w-28 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium"
              />
            </div>

            {effectiveSigPreviewUrl ? (
              <div className="inline-flex items-center gap-2 rounded-md border border-emerald-200 bg-white px-2 py-1">
                <img
                  src={effectiveSigPreviewUrl}
                  alt="Principal Digital Signature Preview"
                  className="h-6 max-w-[90px] object-contain"
                />
                <span className="text-[10px] font-semibold text-emerald-700">
                  {customSigDataUrl ? 'Uploaded Override' : 'Institution Default'}
                </span>
              </div>
            ) : (
              <span className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-0.5 font-medium">
                {includeSignature ? 'No signature set — upload PNG/JPG →' : 'Signature hidden (blank box)'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={sigRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) handleSignatureUpload(f)
                e.target.value = ''
              }}
            />
            <button
              type="button"
              onClick={() => sigRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50"
            >
              <Upload className="h-3.5 w-3.5" />
              {effectiveSigPreviewUrl ? 'Change Signature' : 'Upload Signature (PNG/JPG)'}
            </button>

            {customSigFile && (
              <>
                <button
                  type="button"
                  disabled={savingDefaultSig}
                  onClick={() => void handleSaveSignatureAsDefault()}
                  className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingDefaultSig ? 'Saving...' : 'Save as Default'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCustomSigFile(null)
                    setCustomSigDataUrl(null)
                    setSigNotice(null)
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-100"
                  title="Revert to saved institution signature"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>

          {sigNotice && (
            <p className="w-full text-[11px] text-emerald-800 flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              {sigNotice}
            </p>
          )}
        </div>

        {/* Branch-Wise & Section-Wise Quick Download / Distribution Batches */}
        {sectionBatches.length > 0 && (
          <div className="pt-2 border-t border-slate-100 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-indigo-600" />
                Branch &amp; Section Distribution Batches ({sectionBatches.length}) — click any batch to print/save PDF
              </span>
              {sectionBatches.length > 1 && (
                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={splitPagesBySection}
                    onChange={(e) => setSplitPagesBySection(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  Start each Branch / Section on a fresh A4 page
                </label>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
              {sectionBatches.map((batch) => {
                const secText = batch.section_label === 'UNASSIGNED' ? 'No Sec' : `Sec ${batch.section_label}`
                return (
                  <button
                    key={batch.id}
                    type="button"
                    disabled={isPrinting}
                    onClick={() =>
                      void printCardsGrid(batch.cards, {
                        splitBySection: true,
                        titleOverride: buildIdBatchDocumentTitle({
                          branchFilter: batch.program_code,
                          semFilter: String(batch.sem),
                          sectionFilter: batch.section_label,
                          count: batch.cards.length,
                        }),
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 px-2.5 py-1 text-[11px] font-semibold text-indigo-900 transition disabled:opacity-40"
                    title={`Print ${batch.cards.length} IDs (${batch.pageCount} A4 page(s)) for ${batch.program_code} Sem ${batch.sem} ${secText}`}
                  >
                    <Printer className="h-3 w-3 text-indigo-600" />
                    <span>
                      {batch.program_code} · S{batch.sem} · {secText}
                    </span>
                    <span className="rounded-full bg-white px-1.5 py-0.2 text-[10px] font-bold text-slate-700">
                      {batch.cards.length} · {batch.pageCount}p
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
              <tr>
                <th className="px-4 py-2.5 font-semibold">USN</th>
                <th className="px-4 py-2.5 font-semibold">Student Name</th>
                <th className="px-4 py-2.5 font-semibold">Branch / Sem / Sec</th>
                <th className="px-4 py-2.5 font-semibold">Photo</th>
                <th className="px-4 py-2.5 font-semibold text-right">Single Card</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeDeck.slice(0, 150).map((c) => (
                <tr key={c.key} className="hover:bg-slate-50">
                  <td className="px-4 py-2 font-mono font-semibold text-slate-900">{c.usn}</td>
                  <td className="px-4 py-2 text-slate-700">{c.full_name}</td>
                  <td className="px-4 py-2 text-slate-600">
                    {c.program_code} · Sem {c.sem}
                    {c.section_name ? ` · Sec ${c.section_name}` : ''}
                  </td>
                  <td className="px-4 py-2">
                    <span
                      className={
                        c.photo_url
                          ? 'rounded-full bg-emerald-50 text-emerald-700 px-2 py-0.5 text-[10px] font-semibold'
                          : 'rounded-full bg-amber-50 text-amber-800 px-2 py-0.5 text-[10px] font-semibold'
                      }
                    >
                      {c.photo_url ? 'Linked' : 'Fallback / Pending'}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right">
                    <button
                      type="button"
                      disabled={isPrinting}
                      onClick={() => void printCardsGrid([c], { splitBySection: false })}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Printer className="h-3 w-3" />
                      Print ID
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
