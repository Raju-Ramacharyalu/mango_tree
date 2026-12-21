import type { CourseSlotType } from '@/modules/governance/studentMappingHelpers'

export interface ParsedSpecializationCsvRow {
  row_number: number
  usn: string
  primary_spec: string
  secondary_spec: string
}

export interface ParsedElectiveCsvRow {
  row_number: number
  usn: string
  course_code: string
  slot_type: CourseSlotType | null
  basket_code: string | null
}

function normalizeRecordKeys(raw: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw)) {
    const key = k.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
    out[key] = String(v ?? '').trim()
  }
  return out
}

export function normalizeSlotTypeInput(raw: string): CourseSlotType | null {
  const s = raw.trim().toUpperCase().replace(/[\s-]+/g, '_')
  if (!s) return null
  if (s === 'PE' || s === 'PROF_ELECTIVE' || s === 'PROFESSIONAL_ELECTIVE' || s === 'ELECTIVE') return 'PE'
  if (s === 'OE' || s === 'OPEN_ELECTIVE') return 'OE'
  if (s === 'SPEC' || s === 'SPEC_ELECTIVE' || s === 'SPECIALIZATION' || s === 'TRACK') return 'SPEC_ELECTIVE'
  if (s === 'AUDIT' || s === 'NON_CREDIT') return 'AUDIT'
  if (s === 'EQUIVALENCE' || s === 'EQ' || s === 'BRIDGE') return 'EQUIVALENCE'
  if (s === 'CORE') return 'CORE'
  if (s === 'LAB') return 'LAB'
  if (s === 'INTEGRATED') return 'INTEGRATED'
  if (s === 'PROJECT') return 'PROJECT'
  return null
}

export function parseSpecializationCsvRecords(
  records: Array<Record<string, unknown>>
): ParsedSpecializationCsvRow[] {
  const rows: ParsedSpecializationCsvRow[] = []
  records.forEach((raw, idx) => {
    const n = normalizeRecordKeys(raw)
    const usn = (
      n.usn ||
      n.registration_number ||
      n.registration_no ||
      n.reg_no ||
      n.student_usn ||
      ''
    )
      .trim()
      .toUpperCase()
    const primary = (
      n.primary_specialization ||
      n.specialization ||
      n.specialization_1 ||
      n.spec_1 ||
      n.spec1 ||
      n.primary_spec ||
      n.track ||
      n.major ||
      ''
    ).trim()
    const secondary = (
      n.secondary_specialization ||
      n.dual_specialization ||
      n.specialization_2 ||
      n.spec_2 ||
      n.spec2 ||
      n.secondary_spec ||
      n.minor ||
      ''
    ).trim()

    if (!usn || !primary) return
    rows.push({
      row_number: idx + 1,
      usn,
      primary_spec: primary,
      secondary_spec: secondary,
    })
  })
  return rows
}

export function resolveSpecializationId(
  specInput: string,
  specializations: Array<{ id: string; code: string; name: string }>
): string | null {
  const clean = specInput.trim().toUpperCase()
  if (!clean) return null
  const compact = clean.replace(/[^A-Z0-9]/g, '')
  const exactCode = specializations.find((s) => s.code.trim().toUpperCase() === clean)
  if (exactCode) return exactCode.id
  const exactName = specializations.find((s) => s.name.trim().toUpperCase() === clean)
  if (exactName) return exactName.id
  const compactHit = specializations.find(
    (s) =>
      s.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') === compact ||
      s.name.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') === compact
  )
  return compactHit?.id ?? null
}

export function parseElectiveCsvRecords(
  records: Array<Record<string, unknown>>
): ParsedElectiveCsvRow[] {
  const out: ParsedElectiveCsvRow[] = []

  records.forEach((raw, idx) => {
    const n = normalizeRecordKeys(raw)
    const usn = (
      n.usn ||
      n.registration_number ||
      n.registration_no ||
      n.reg_no ||
      n.student_usn ||
      ''
    )
      .trim()
      .toUpperCase()
    if (!usn) return

    const basket = (n.basket_code || n.basket || n.elective_basket_code || '').trim().toUpperCase() || null

    const singleCode = (n.course_code || n.subject_code || n.course || '').replace(/\s+/g, '').toUpperCase()
    if (singleCode) {
      const slot = normalizeSlotTypeInput(n.slot_type || n.course_slot_type || n.course_type || n.type || '')
      out.push({
        row_number: idx + 1,
        usn,
        course_code: singleCode,
        slot_type: slot,
        basket_code: basket,
      })
    }

    const wideColumns: Array<{ keys: string[]; slot: CourseSlotType }> = [
      {
        keys: [
          'pe',
          'pe_code',
          'pe_course_code',
          'pe1',
          'pe_1',
          'pe2',
          'pe_2',
          'pe3',
          'pe_3',
          'prof_elective',
          'professional_elective',
        ],
        slot: 'PE',
      },
      { keys: ['oe', 'oe_code', 'oe_course_code', 'oe1', 'oe_1', 'oe2', 'oe_2', 'open_elective'], slot: 'OE' },
      {
        keys: [
          'spec_course_code',
          'spec_elective',
          'spec_elective_1',
          'spec_elective_2',
          'spec_course_1',
          'spec_course_2',
        ],
        slot: 'SPEC_ELECTIVE',
      },
      { keys: ['audit', 'audit_course_code', 'audit_course'], slot: 'AUDIT' },
      { keys: ['equivalence', 'eq_course_code', 'equivalence_course'], slot: 'EQUIVALENCE' },
    ]

    for (const group of wideColumns) {
      for (const key of group.keys) {
        const val = (n[key] || '').trim()
        if (!val) continue
        const parts = val
          .split(/[;|]/)
          .map((c) => c.replace(/\s+/g, '').toUpperCase())
          .filter(Boolean)
        for (const code of parts) {
          out.push({
            row_number: idx + 1,
            usn,
            course_code: code,
            slot_type: group.slot,
            basket_code: basket,
          })
        }
      }
    }
  })

  return out
}

export function buildSpecializationTemplateCsv(sampleUsns: string[], specCodes: string[]): string {
  const s1 = specCodes[0] ?? 'FINANCE'
  const s2 = specCodes[1] ?? 'MARKETING'
  const s3 = specCodes[2] ?? 'HR'
  const u1 = sampleUsns[0] ?? '1XX25BA001'
  const u2 = sampleUsns[1] ?? '1XX25BA002'
  return [
    'usn,primary_specialization,secondary_specialization',
    `${u1},${s1},${s2}`,
    `${u2},${s3},`,
  ].join('\r\n')
}

export function buildElectiveTemplateCsv(sampleUsns: string[]): string {
  const u1 = sampleUsns[0] ?? '1XX24CS001'
  const u2 = sampleUsns[1] ?? '1XX24CS002'
  return [
    'usn,pe_course_code,oe_course_code,course_code,slot_type,basket_code',
    `${u1},BCS515B,BME554A,,,`,
    `${u2},,,BCS515C,PE,PE-1`,
  ].join('\r\n')
}
