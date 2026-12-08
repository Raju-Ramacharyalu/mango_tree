import { useEffect, useMemo, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import Papa from 'papaparse'
import {
  BookOpen,
  ChevronLeft,
  Save,
  Send,
  Download,
  UploadCloud,
  Printer,
  Hash,
  User,
  CheckCircle2,
  AlertTriangle,
  Info,
  Calculator,
  PenLine,
} from 'lucide-react'
import { supabase } from '@/services/supabase'
import { useAppStore } from '@/app/useAppStore'
import type {
  FacultyProfileSummary,
  FacultySectionAllocationItem,
  SectionRosterResponse,
} from '@/types/facultyPortal'
import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  renderWatermarkHtml,
} from '@/modules/exams/printBranding'
import { cn } from '@/utils/cn'
import {
  buildRubricCsvColumns,
  computeRubricScore,
  inferPresetFromCourseType,
  isMultiSlotRubric,
  matchCsvRecordToRubricComponents,
  STANDARD_RUBRIC_PRESETS,
  summarizeRubricMarks,
  type BosRubricRow,
  type CieEntryMode,
  type EvalMode,
  type StandardRubricPresetKey,
} from './cieRubricHelpers'

interface MarkDraft {
  student_id: string
  usn: string
  full_name: string
  theory: string
  practical: string
  total: string
  is_absent: boolean
  /** Keyed by `${rubric.id}` (or `${rubric.id}::1`, `::2`, `::3` for AVERAGE_BEST_2 / AVERAGE_ALL) */
  components: Record<string, string>
}

interface Props {
  institutionId: string
  institutionName: string
  activeCycleId: string | null
  faculty: FacultyProfileSummary
  allocations: FacultySectionAllocationItem[]
  onBack: () => void
  initialAllocation?: FacultySectionAllocationItem | null
}

export function FacultyCieMarksPanel({
  institutionId,
  institutionName,
  activeCycleId,
  faculty,
  allocations,
  onBack,
  initialAllocation = null,
}: Props) {
  const { session } = useAppStore()
  const [selectedClass, setSelectedClass] = useState<FacultySectionAllocationItem | null>(null)
  const [loadingRoster, setLoadingRoster] = useState(false)
  const [entryMode, setEntryMode] = useState<CieEntryMode>('RUBRIC')
  const [evalType, setEvalType] = useState<EvalMode>('THEORY')
  const [presetKey, setPresetKey] = useState<StandardRubricPresetKey>('THEORY_25_25')
  const [bosRubrics, setBosRubrics] = useState<BosRubricRow[]>([])
  const [bosRubricSourceLabel, setBosRubricSourceLabel] = useState<string | null>(null)
  const [submissionStatus, setSubmissionStatus] = useState<'DRAFT' | 'SUBMITTED' | 'APPROVED'>('DRAFT')
  const [rows, setRows] = useState<MarkDraft[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (initialAllocation && (!selectedClass || selectedClass.id !== initialAllocation.id)) {
      void handleSelectClass(initialAllocation)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAllocation?.id])

  const hasBosRubrics = bosRubrics.length > 0
  const activeRubrics = useMemo<BosRubricRow[]>(
    () => (hasBosRubrics ? bosRubrics : STANDARD_RUBRIC_PRESETS[presetKey].rubrics),
    [hasBosRubrics, bosRubrics, presetKey]
  )

  const isRubricMode = entryMode === 'RUBRIC'
  const activeTotalMax = isRubricMode
    ? activeRubrics.reduce((s, r) => s + Number(r.scaled_to || 0), 0) || 50
    : evalType === 'NON_CREDIT'
      ? 100
      : 50
  const maxPerField = evalType === 'INTEGRATED' ? 25 : evalType === 'NON_CREDIT' ? 100 : 50
  const isLocked = submissionStatus !== 'DRAFT'
  const isIntegratedManual = !isRubricMode && evalType === 'INTEGRATED'

  const handleSelectClass = async (cls: FacultySectionAllocationItem) => {
    setSelectedClass(cls)
    setLoadingRoster(true)
    setNotice(null)
    setErrorMsg(null)
    try {
      const [rosterRes, exactRubricRes] = await Promise.all([
        supabase.rpc('get_faculty_section_roster', {
          p_institution_id: institutionId,
          p_allocation_id: cls.id,
        }),
        supabase
          .from('course_evaluation_rubrics')
          .select('id, component_name, component_type, max_marks, scaled_to, calculation_logic, sort_order')
          .eq('institution_id', institutionId)
          .eq('course_id', cls.course_id)
          .eq('academic_year', cls.academic_year)
          .eq('term', cls.term)
          .order('sort_order', { ascending: true }),
      ])
      if (rosterRes.error) throw rosterRes.error
      const res = rosterRes.data as SectionRosterResponse

      let loadedRubrics = ((exactRubricRes.data ?? []) as BosRubricRow[]).filter((r) => r.scaled_to > 0)
      let sourceLabel: string | null = loadedRubrics.length > 0 ? `BOS Rubric (${cls.academic_year} ${cls.term})` : null

      if (loadedRubrics.length === 0) {
        const { data: fallbackRows } = await supabase
          .from('course_evaluation_rubrics')
          .select('id, component_name, component_type, max_marks, scaled_to, calculation_logic, sort_order, academic_year, term')
          .eq('institution_id', institutionId)
          .eq('course_id', cls.course_id)
          .gt('scaled_to', 0)
          .order('academic_year', { ascending: false })
          .order('created_at', { ascending: false })
          .order('sort_order', { ascending: true })
          .limit(20)

        if (fallbackRows && fallbackRows.length > 0) {
          const latestAy = fallbackRows[0].academic_year as string
          const latestTerm = fallbackRows[0].term as string
          loadedRubrics = (fallbackRows as Array<BosRubricRow & { academic_year: string; term: string }>)
            .filter((r) => r.academic_year === latestAy && r.term === latestTerm)
            .sort((a, b) => a.sort_order - b.sort_order)
          sourceLabel = `BOS Rubric (Inherited ${latestAy} ${latestTerm})`
        }
      }

      setBosRubrics(loadedRubrics)
      setBosRubricSourceLabel(sourceLabel)
      setSubmissionStatus(res.submission?.status ?? 'DRAFT')

      const inferredPreset = inferPresetFromCourseType(cls.course_type)
      setPresetKey(inferredPreset)
      setEvalType(
        inferredPreset === 'IPCC_15_10_15_10'
          ? 'INTEGRATED'
          : inferredPreset === 'NON_CREDIT_100'
            ? 'NON_CREDIT'
            : 'THEORY'
      )

      const savedCompMap = new Map<string, Record<string, string>>()
      let detectedMode: CieEntryMode | null = null
      let detectedPreset: StandardRubricPresetKey | null = null

      if (res.submission?.id) {
        const { data: cmRows } = await supabase
          .from('cie_marks')
          .select('student_id, component_marks_json')
          .eq('submission_id', res.submission.id)
        for (const cm of cmRows ?? []) {
          const obj = cm.component_marks_json as Record<string, unknown> | null
          if (obj && typeof obj === 'object') {
            if (!detectedMode && (obj.__entry_mode === 'MANUAL' || obj.__entry_mode === 'RUBRIC')) {
              detectedMode = obj.__entry_mode
            }
            if (
              !detectedPreset &&
              typeof obj.__preset_key === 'string' &&
              obj.__preset_key in STANDARD_RUBRIC_PRESETS
            ) {
              detectedPreset = obj.__preset_key as StandardRubricPresetKey
            }
            const strMap: Record<string, string> = {}
            for (const [k, v] of Object.entries(obj)) {
              if (k.startsWith('__')) continue
              if (v !== null && v !== undefined && String(v).trim() !== '') strMap[k] = String(v)
            }
            savedCompMap.set(cm.student_id as string, strMap)
          }
        }
      }

      if (detectedPreset && loadedRubrics.length === 0) {
        setPresetKey(detectedPreset)
      }
      const hasAnySavedComp = Array.from(savedCompMap.values()).some((m) => Object.keys(m).length > 0)
      setEntryMode(detectedMode ?? (loadedRubrics.length > 0 || hasAnySavedComp ? 'RUBRIC' : 'MANUAL'))

      setRows(
        (res.students ?? []).map((s) => ({
          student_id: s.student_id,
          usn: s.usn,
          full_name: s.full_name,
          theory: s.has_saved ? String(s.theory_marks) : '',
          practical: s.has_saved ? String(s.practical_marks) : '',
          total: s.has_saved ? String(s.total_marks) : '',
          is_absent: Boolean(s.is_absent),
          components: savedCompMap.get(s.student_id) ?? {},
        }))
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load section roster')
      setRows([])
      setBosRubrics([])
      setBosRubricSourceLabel(null)
    } finally {
      setLoadingRoster(false)
    }
  }

  const handleSwitchEntryMode = (nextMode: CieEntryMode) => {
    if (isLocked || nextMode === entryMode) return
    setEntryMode(nextMode)
    setNotice(null)
    if (nextMode === 'RUBRIC') {
      setRows((prev) =>
        prev.map((r) => {
          if (r.is_absent) return r
          const sum = summarizeRubricMarks(activeRubrics, r.components)
          if (!sum.hasAny) return r
          return {
            ...r,
            theory: String(sum.theory),
            practical: String(sum.practical),
            total: String(sum.total),
          }
        })
      )
    } else {
      setRows((prev) =>
        prev.map((r) => {
          if (r.is_absent) return r
          if (evalType !== 'INTEGRATED' && r.total !== '') {
            return { ...r, theory: r.total, practical: '0' }
          }
          return r
        })
      )
    }
  }

  const handlePresetChange = (nextKey: StandardRubricPresetKey) => {
    if (isLocked) return
    setPresetKey(nextKey)
    const nextRubrics = STANDARD_RUBRIC_PRESETS[nextKey].rubrics
    setRows((prev) =>
      prev.map((r) => {
        if (r.is_absent) return r
        const sum = summarizeRubricMarks(nextRubrics, r.components)
        if (!sum.hasAny) return r
        return {
          ...r,
          theory: String(sum.theory),
          practical: String(sum.practical),
          total: String(sum.total),
        }
      })
    )
  }

  const handleMarkChange = (idx: number, field: 'theory' | 'practical', raw: string) => {
    if (isLocked) return
    let clean = raw.replace(/[^0-9.]/g, '')
    if (clean && parseFloat(clean) > maxPerField) clean = String(maxPerField)
    setRows((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r
        const next = { ...r, [field]: clean }
        if (isIntegratedManual) {
          const sum = (parseFloat(next.theory) || 0) + (parseFloat(next.practical) || 0)
          next.total = next.theory === '' && next.practical === '' ? '' : String(sum)
        } else {
          next.total = next.theory
        }
        return next
      })
    )
  }

  const handleComponentChange = (idx: number, compKey: string, maxAllowed: number, raw: string) => {
    if (isLocked) return
    let clean = raw.replace(/[^0-9.]/g, '')
    if (clean && parseFloat(clean) > maxAllowed) clean = String(maxAllowed)
    setRows((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r
        const nextComp = { ...r.components, [compKey]: clean }
        const sum = summarizeRubricMarks(activeRubrics, nextComp)
        return {
          ...r,
          components: nextComp,
          theory: sum.hasAny ? String(sum.theory) : '',
          practical: sum.hasAny ? String(sum.practical) : '',
          total: sum.hasAny ? String(sum.total) : '',
        }
      })
    )
  }

  const toggleAbsent = (idx: number) => {
    if (isLocked) return
    setRows((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r
        const nextAb = !r.is_absent
        return {
          ...r,
          is_absent: nextAb,
          theory: nextAb ? '0' : '',
          practical: nextAb ? '0' : '',
          total: nextAb ? '0' : '',
          components: nextAb ? {} : r.components,
        }
      })
    )
  }

  const exportCsv = () => {
    if (!selectedClass) return
    const esc = (s: string) => `"${String(s).replace(/"/g, '""')}"`
    let header = ''
    let bodyLines: string[] = []

    if (isRubricMode) {
      const cols = buildRubricCsvColumns(activeRubrics)
      header = ['USN', 'Student Name', ...cols.map((c) => c.header), `Total CIE (${activeTotalMax})`, 'Status']
        .map(esc)
        .join(',')
      bodyLines = rows.map((r) => {
        const compVals = cols.map((c) => (r.is_absent ? '' : r.components[c.key] ?? ''))
        return [r.usn, r.full_name, ...compVals, r.is_absent ? '0' : r.total || '', r.is_absent ? 'ABSENT' : 'PRESENT']
          .map(esc)
          .join(',')
      })
    } else {
      header = isIntegratedManual
        ? 'USN,Student Name,Theory Marks (25),Practical Marks (25),Total CIE Marks,Status'
        : `USN,Student Name,Total CIE Marks (${maxPerField}),Status`
      bodyLines = rows.map((r) => {
        const st = r.is_absent ? 'ABSENT' : 'PRESENT'
        return isIntegratedManual
          ? `${esc(r.usn)},${esc(r.full_name)},${esc(r.theory)},${esc(r.practical)},${esc(r.total)},${esc(st)}`
          : `${esc(r.usn)},${esc(r.full_name)},${esc(r.total)},${esc(st)}`
      })
    }

    const blob = new Blob(['\uFEFF' + [header, ...bodyLines].join('\r\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `IA_Marks_${selectedClass.course_code}_Sec${selectedClass.section_name}_${isRubricMode ? 'Rubric' : 'Manual'}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleCsvUpload = (file: File) => {
    if (isLocked) return
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (parsed) => {
        const recordByUsn = new Map<string, Record<string, string>>()
        for (const rec of parsed.data) {
          for (const [k, v] of Object.entries(rec)) {
            if (k.toLowerCase().includes('usn')) {
              const u = String(v ?? '').trim().toUpperCase()
              if (u) recordByUsn.set(u, rec)
              break
            }
          }
        }

        let matched = 0
        let componentMatches = 0

        setRows((prev) =>
          prev.map((r) => {
            const rec = recordByUsn.get(r.usn.toUpperCase())
            if (!rec) return r
            matched += 1

            let th = ''
            let pr = ''
            let tot = ''
            let ab = false
            for (const [k, v] of Object.entries(rec)) {
              const lk = k.toLowerCase()
              const val = String(v ?? '').trim()
              if (lk.includes('status') && val.toUpperCase().startsWith('AB')) ab = true
              else if (lk.includes('theory') && !lk.includes('ia')) th = val.replace(/[^0-9.]/g, '')
              else if (lk.includes('practical')) pr = val.replace(/[^0-9.]/g, '')
              else if (lk.includes('total') && !lk.includes('status')) tot = val.replace(/[^0-9.]/g, '')
            }

            if (ab) {
              return { ...r, is_absent: true, theory: '0', practical: '0', total: '0', components: {} }
            }

            if (isRubricMode) {
              const { components, matchedAnyComponent } = matchCsvRecordToRubricComponents(rec, activeRubrics)
              if (matchedAnyComponent) {
                componentMatches += 1
                const mergedComp = { ...r.components, ...components }
                const sum = summarizeRubricMarks(activeRubrics, mergedComp)
                return {
                  ...r,
                  is_absent: false,
                  components: mergedComp,
                  theory: sum.hasAny ? String(sum.theory) : r.theory,
                  practical: sum.hasAny ? String(sum.practical) : r.practical,
                  total: sum.hasAny ? String(sum.total) : r.total,
                }
              }
            }

            const tNum = th || tot ? Math.min(activeTotalMax, parseFloat(th || tot) || 0) : ''
            const pNum = pr ? Math.min(maxPerField, parseFloat(pr) || 0) : ''
            const totalVal = isIntegratedManual
              ? String((Number(tNum) || 0) + (Number(pNum) || 0))
              : String(tNum)
            return {
              ...r,
              is_absent: false,
              theory: String(tNum),
              practical: String(pNum),
              total: totalVal,
            }
          })
        )
        setErrorMsg(null)
        setNotice(
          isRubricMode && componentMatches > 0
            ? `Auto-calculated rubric marks for ${componentMatches} of ${matched} student(s). Review and click Save Draft or Submit to HOD.`
            : `Mapped CSV marks onto ${matched} student(s). Review and click Save Draft or Submit to HOD.`
        )
      },
    })
  }

  const saveMutation = useMutation({
    mutationFn: async (submitToHod: boolean) => {
      if (!selectedClass) throw new Error('No class selected.')
      if (rows.length === 0) throw new Error('No students found in this section.')
      const targetStatus: 'DRAFT' | 'SUBMITTED' = submitToHod ? 'SUBMITTED' : 'DRAFT'
      const maxTotal = activeTotalMax || 50

      const { data: subRow, error: subErr } = await supabase
        .from('cie_submissions')
        .upsert(
          {
            institution_id: institutionId,
            exam_cycle_id: activeCycleId ?? selectedClass.exam_cycle_id ?? null,
            allocation_id: selectedClass.id,
            academic_year: selectedClass.academic_year,
            term: selectedClass.term,
            program_id: selectedClass.program_id,
            academic_unit_id: selectedClass.academic_unit_id,
            course_id: selectedClass.course_id,
            course_code: selectedClass.course_code,
            semester_number: selectedClass.semester_number,
            section_name: selectedClass.section_name,
            staff_profile_id: faculty.id,
            faculty_code: faculty.employee_code,
            max_cie_marks: maxTotal,
            status: targetStatus,
            submitted_at: submitToHod ? new Date().toISOString() : null,
            created_by: session?.user.id ?? null,
            updated_by: session?.user.id ?? null,
          },
          { onConflict: 'institution_id,academic_year,term,program_id,semester_number,section_name,course_id' }
        )
        .select('id')
        .single()
      if (subErr) throw subErr

      const payloads = rows.map((r) => {
        const meta: Record<string, string | number> = {
          __entry_mode: entryMode,
          ...(!hasBosRubrics && isRubricMode ? { __preset_key: presetKey } : {}),
        }

        if (r.is_absent) {
          return {
            institution_id: institutionId,
            submission_id: subRow.id as string,
            student_id: r.student_id,
            usn: r.usn,
            theory_marks: 0,
            practical_marks: 0,
            total_marks: 0,
            is_absent: true,
            component_marks_json: meta,
            updated_by: session?.user.id ?? null,
          }
        }
        if (isRubricMode) {
          const sum = summarizeRubricMarks(activeRubrics, r.components)
          const namedSummary: Record<string, string | number> = { ...r.components, ...meta }
          for (const rub of activeRubrics) {
            namedSummary[`__scaled::${rub.component_name}`] = computeRubricScore(rub, r.components)
          }
          return {
            institution_id: institutionId,
            submission_id: subRow.id as string,
            student_id: r.student_id,
            usn: r.usn,
            theory_marks: sum.hasAny ? sum.theory : parseFloat(r.theory) || 0,
            practical_marks: sum.hasAny ? sum.practical : parseFloat(r.practical) || 0,
            total_marks: sum.hasAny ? sum.total : parseFloat(r.total) || 0,
            is_absent: false,
            component_marks_json: namedSummary,
            updated_by: session?.user.id ?? null,
          }
        }
        return {
          institution_id: institutionId,
          submission_id: subRow.id as string,
          student_id: r.student_id,
          usn: r.usn,
          theory_marks: parseFloat(r.theory) || 0,
          practical_marks: isIntegratedManual ? parseFloat(r.practical) || 0 : 0,
          total_marks: isIntegratedManual
            ? (parseFloat(r.theory) || 0) + (parseFloat(r.practical) || 0)
            : parseFloat(r.theory) || 0,
          is_absent: false,
          component_marks_json: { ...r.components, ...meta },
          updated_by: session?.user.id ?? null,
        }
      })

      const { error: marksErr } = await supabase
        .from('cie_marks')
        .upsert(payloads, { onConflict: 'submission_id,student_id' })
      if (marksErr) throw marksErr

      return targetStatus
    },
    onSuccess: (status) => {
      setErrorMsg(null)
      setSubmissionStatus(status)
      setNotice(
        status === 'SUBMITTED'
          ? 'Marks locked and submitted to HOD / Dean for verification.'
          : 'Draft marks saved securely.'
      )
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Save failed'),
  })

  const printOfficialCiePdf = async () => {
    if (!selectedClass) return
    const branding = await fetchInstitutionBranding(institutionId, institutionName)

    let tableHead = ''
    let tableBody = ''

    if (isRubricMode) {
      tableHead = `<tr><th style="width:34px;text-align:center">Sl.</th><th style="width:104px">USN</th><th>Student Name</th>${activeRubrics
        .map((r) => `<th style="text-align:center">${escapeHtml(r.component_name)}<br/>(${r.scaled_to})</th>`)
        .join('')}<th style="width:62px;text-align:center">Total<br/>(${activeTotalMax})</th></tr>`
      tableBody = rows
        .map(
          (r, i) => `<tr>
            <td style="text-align:center">${i + 1}</td>
            <td style="font-family:monospace;font-weight:700">${escapeHtml(r.usn)}</td>
            <td>${escapeHtml(r.full_name)}</td>
            ${activeRubrics
              .map((rub) => `<td style="text-align:center">${r.is_absent ? 'AB' : computeRubricScore(rub, r.components)}</td>`)
              .join('')}
            <td style="text-align:center;font-weight:700">${r.is_absent ? 'AB' : escapeHtml(r.total || '0')}</td>
          </tr>`
        )
        .join('')
    } else {
      const maxLabel = evalType === 'NON_CREDIT' ? '100' : '50'
      tableHead = isIntegratedManual
        ? `<tr><th style="width:40px;text-align:center">Sl.</th><th style="width:110px">USN</th><th>Student Name</th><th style="width:68px;text-align:center">Theory (25)</th><th style="width:74px;text-align:center">Practical (25)</th><th style="width:68px;text-align:center">Total (50)</th></tr>`
        : `<tr><th style="width:40px;text-align:center">Sl.</th><th style="width:110px">USN</th><th>Student Name</th><th style="width:90px;text-align:center">CIE Marks (${maxLabel})</th></tr>`
      tableBody = rows
        .map((r, i) =>
          isIntegratedManual
            ? `<tr><td style="text-align:center">${i + 1}</td><td style="font-family:monospace;font-weight:700">${escapeHtml(r.usn)}</td><td>${escapeHtml(r.full_name)}</td><td style="text-align:center">${r.is_absent ? 'AB' : escapeHtml(r.theory || '-')}</td><td style="text-align:center">${r.is_absent ? 'AB' : escapeHtml(r.practical || '-')}</td><td style="text-align:center;font-weight:700">${r.is_absent ? 'AB' : escapeHtml(r.total || '0')}</td></tr>`
            : `<tr><td style="text-align:center">${i + 1}</td><td style="font-family:monospace;font-weight:700">${escapeHtml(r.usn)}</td><td>${escapeHtml(r.full_name)}</td><td style="text-align:center;font-weight:700">${r.is_absent ? 'AB' : escapeHtml(r.total || '0')}</td></tr>`
        )
        .join('')
    }

    openBrandedPrintWindow({
      title: `IA_Marks_${selectedClass.course_code}_Sec${selectedClass.section_name}`,
      landscape: isRubricMode && activeRubrics.length >= 4,
      branding,
      watermarkMode: 'fixed',
      bodyHtml: `
        ${renderWatermarkHtml(branding, 'per-page')}
        ${renderBrandedHeaderHtml(
          branding,
          'OFFICIAL INTERNAL ASSESSMENT (CIE) MARKS',
          `Department: ${selectedClass.department_name || selectedClass.program_code} | ${selectedClass.program_code} · Sem ${selectedClass.semester_number} · Sec ${selectedClass.section_name}`
        )}
        <div class="meta">
          <span><strong>Course:</strong> ${escapeHtml(selectedClass.course_code)} — ${escapeHtml(selectedClass.course_title)}</span>
          <span><strong>Faculty:</strong> ${escapeHtml(faculty.full_name)} (${escapeHtml(faculty.employee_code)})</span>
          <span><strong>AY / Term:</strong> ${escapeHtml(selectedClass.academic_year)} (${escapeHtml(selectedClass.term)})</span>
        </div>
        <table><thead>${tableHead}</thead><tbody>${tableBody}</tbody></table>
        <div class="signatures">
          <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Signature of Faculty</span></div>
          <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Signature of Course Coordinator</span></div>
          <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Signature of HOD / Dean</span></div>
        </div>
      `,
    })
  }

  if (!selectedClass) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">CIE / IA Marks Entry</h2>
            <p className="text-xs text-slate-500">
              Select an assigned section to enter component-wise CIE marks (Auto from Rubrics) or direct final CIE marks.
            </p>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ChevronLeft className="h-4 w-4" /> Back to Portal
          </button>
        </div>

        {allocations.length === 0 ? (
          <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-xs text-blue-900 flex items-center gap-2">
            <Info className="h-4 w-4 shrink-0" />
            No classroom sections are currently allocated to your Faculty ID. Ask your HOD / Dean to map sections in Department Desk (HOD) → Section &amp; Faculty Allocations.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {allocations.map((cls) => (
              <button
                key={cls.id}
                type="button"
                onClick={() => handleSelectClass(cls)}
                className="text-left rounded-xl border border-slate-200 bg-white p-4 hover:border-indigo-400 hover:shadow-xs transition space-y-2"
              >
                <div className="flex items-center gap-2 text-indigo-900 font-bold text-sm">
                  <BookOpen className="h-4 w-4 text-indigo-600" />
                  <span className="font-mono">{cls.course_code}</span>
                </div>
                <p className="text-xs text-slate-700 font-medium line-clamp-2">{cls.course_title}</p>
                <div className="flex items-center justify-between pt-1">
                  <span className="rounded bg-indigo-50 text-indigo-800 px-2 py-0.5 text-[11px] font-bold">
                    {cls.program_code} · Sem {cls.semester_number} · Sec {cls.section_name}
                  </span>
                  <span className="rounded bg-slate-100 text-slate-600 px-2 py-0.5 text-[10px] font-semibold">
                    {cls.course_type}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedClass(null)}
              className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-slate-900"
            >
              <ChevronLeft className="h-4 w-4" /> Class List
            </button>

            <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 text-xs">
              <button
                type="button"
                disabled={isLocked}
                onClick={() => handleSwitchEntryMode('RUBRIC')}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-bold transition disabled:opacity-60',
                  isRubricMode
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-700 hover:text-slate-900'
                )}
              >
                <Calculator className="h-3.5 w-3.5" /> Auto from CIE Rubrics
              </button>
              <button
                type="button"
                disabled={isLocked}
                onClick={() => handleSwitchEntryMode('MANUAL')}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-bold transition disabled:opacity-60',
                  !isRubricMode
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-700 hover:text-slate-900'
                )}
              >
                <PenLine className="h-3.5 w-3.5" /> Manual Final Entry
              </button>
            </div>

            {isRubricMode ? (
              hasBosRubrics ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 border border-indigo-200 px-2.5 py-1.5 text-xs font-bold text-indigo-900">
                  {bosRubricSourceLabel ?? 'BOS Rubric'} ({activeRubrics.length} Components · Max {activeTotalMax})
                </span>
              ) : (
                <select
                  disabled={isLocked}
                  value={presetKey}
                  onChange={(e) => handlePresetChange(e.target.value as StandardRubricPresetKey)}
                  className="rounded-md border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 text-xs font-bold text-indigo-900 disabled:bg-slate-100"
                >
                  {(Object.keys(STANDARD_RUBRIC_PRESETS) as StandardRubricPresetKey[]).map((k) => (
                    <option key={k} value={k}>
                      Rubric Preset: {STANDARD_RUBRIC_PRESETS[k].label}
                    </option>
                  ))}
                </select>
              )
            ) : (
              <select
                disabled={isLocked}
                value={evalType}
                onChange={(e) => setEvalType(e.target.value as EvalMode)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-indigo-900 disabled:bg-slate-100"
              >
                <option value="THEORY">Theory (50)</option>
                <option value="INTEGRATED">Integrated (25T + 25P)</option>
                <option value="NON_CREDIT">Non-Credit (100)</option>
                <option value="PROJECT">Project (50)</option>
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white',
                isLocked ? 'opacity-40 cursor-not-allowed' : 'hover:bg-emerald-700 cursor-pointer'
              )}
            >
              <UploadCloud className="h-3.5 w-3.5" /> Upload CSV
              <input
                type="file"
                accept=".csv"
                disabled={isLocked}
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) handleCsvUpload(f)
                  e.target.value = ''
                }}
              />
            </label>
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
            <span className="font-mono text-xs font-bold text-slate-900">
              {selectedClass.course_code} · Sec {selectedClass.section_name}
            </span>
            <button
              type="button"
              onClick={printOfficialCiePdf}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Printer className="h-3.5 w-3.5" /> Get PDF
            </button>
            <span
              className={cn(
                'rounded-full px-2.5 py-0.5 text-[11px] font-bold',
                submissionStatus === 'APPROVED'
                  ? 'bg-emerald-100 text-emerald-800'
                  : submissionStatus === 'SUBMITTED'
                    ? 'bg-blue-100 text-blue-800'
                    : 'bg-amber-100 text-amber-800'
              )}
            >
              {submissionStatus}
            </span>
          </div>
        </div>

        {isRubricMode && (
          <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 px-3.5 py-2 text-xs text-indigo-950 flex flex-wrap items-center gap-2">
            <strong>{hasBosRubrics ? 'BOS CIE Breakup:' : 'Active Rubric Preset:'}</strong>
            {activeRubrics.map((r) => (
              <span key={r.id} className="rounded bg-white border border-indigo-200 px-2 py-0.5 text-[11px] font-semibold">
                {r.component_name}: Max {r.max_marks} → <strong>{r.scaled_to}</strong> ({r.calculation_logic.replace(/_/g, ' ')})
              </span>
            ))}
            {!hasBosRubrics && (
              <span className="text-[11px] text-indigo-700">
                (No BOS rubric saved for this course yet — using selected preset; BOS can customize in Governance → Curriculum)
              </span>
            )}
          </div>
        )}
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
          {errorMsg}
        </div>
      )}
      {isLocked && (
        <div className="flex items-center gap-2 rounded-md bg-slate-100 border border-slate-300 px-3 py-2 text-xs text-slate-700">
          <Info className="h-4 w-4 shrink-0" />
          This section is locked ({submissionStatus}). Click <strong>Get PDF</strong> to print the official CIE marks sheet.
        </div>
      )}

      {loadingRoster ? (
        <div className="py-10 text-center text-xs text-slate-500">Loading section student roster...</div>
      ) : rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
          No enrolled students found for {selectedClass.program_code} Sem {selectedClass.semester_number} Sec{' '}
          {selectedClass.section_name}.
        </div>
      ) : (
        <div className={cn('grid gap-3', isRubricMode ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3')}>
          {rows.map((r, idx) => {
            const totNum = parseFloat(r.total)
            const isCieFail = !r.is_absent && r.total !== '' && !Number.isNaN(totNum) && activeTotalMax === 50 && totNum < 20
            return (
              <div
                key={r.student_id}
                className={cn(
                  'rounded-xl border border-slate-200 bg-white p-3.5 space-y-3 border-l-4',
                  r.is_absent ? 'border-l-red-500 opacity-75' : isCieFail ? 'border-l-amber-500' : 'border-l-indigo-600'
                )}
              >
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2">
                  <div className="min-w-0">
                    <p className="text-xs font-mono font-bold text-slate-900 flex items-center gap-1">
                      <Hash className="h-3.5 w-3.5 text-slate-400" /> {r.usn}
                      {isCieFail && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.2 text-[9px] font-bold text-amber-900">
                          LOW CIE (&lt;20)
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-slate-600 truncate flex items-center gap-1 mt-0.5">
                      <User className="h-3 w-3 text-slate-400" /> {r.full_name}
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 rounded bg-red-50 border border-red-200 px-2 py-1 text-[10px] font-bold text-red-700 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      disabled={isLocked}
                      checked={r.is_absent}
                      onChange={() => toggleAbsent(idx)}
                      className="rounded border-red-300 text-red-600"
                    />
                    ABSENT
                  </label>
                </div>

                {isRubricMode ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {activeRubrics.map((rub) => {
                        const isMulti = isMultiSlotRubric(rub)
                        const scaledVal = r.is_absent ? 0 : computeRubricScore(rub, r.components)
                        return (
                          <div key={rub.id} className="rounded-lg bg-slate-50 border border-slate-200 p-2 space-y-1">
                            <div className="flex items-center justify-between text-[10px]">
                              <span className="font-bold text-slate-700 truncate">{rub.component_name}</span>
                              <span className="font-mono font-bold text-indigo-700 shrink-0 ml-1">
                                {scaledVal}/{rub.scaled_to}
                              </span>
                            </div>
                            {isMulti ? (
                              <div className="grid grid-cols-3 gap-1">
                                {[1, 2, 3].map((slot) => (
                                  <input
                                    key={slot}
                                    type="text"
                                    inputMode="decimal"
                                    disabled={isLocked || r.is_absent}
                                    value={r.components[`${rub.id}::${slot}`] ?? ''}
                                    placeholder={slot === 3 ? 'IA3' : `IA${slot}`}
                                    title={`IA-${slot} (Max ${rub.max_marks})`}
                                    onChange={(e) =>
                                      handleComponentChange(idx, `${rub.id}::${slot}`, rub.max_marks, e.target.value)
                                    }
                                    className="w-full rounded border border-slate-300 bg-white px-1 py-1 text-center text-[11px] font-semibold disabled:bg-slate-100"
                                  />
                                ))}
                              </div>
                            ) : (
                              <input
                                type="text"
                                inputMode="decimal"
                                disabled={isLocked || r.is_absent}
                                value={r.components[rub.id] ?? ''}
                                placeholder={`0–${rub.max_marks}`}
                                onChange={(e) => handleComponentChange(idx, rub.id, rub.max_marks, e.target.value)}
                                className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-center text-xs font-semibold disabled:bg-slate-100"
                              />
                            )}
                          </div>
                        )
                      })}
                    </div>
                    <div className="flex items-center justify-between rounded-md bg-indigo-50 border border-indigo-200 px-3 py-1.5 text-xs">
                      <span className="font-semibold text-indigo-900">Computed CIE Total (Max {activeTotalMax})</span>
                      <span className={cn('font-extrabold text-sm', r.is_absent ? 'text-red-600' : 'text-indigo-950')}>
                        {r.is_absent ? 'AB' : r.total || '-'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="flex gap-2 items-end">
                    {isIntegratedManual ? (
                      <>
                        <div className="flex-1">
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Theory (25)</label>
                          <input
                            type="text"
                            inputMode="decimal"
                            disabled={isLocked || r.is_absent}
                            value={r.theory}
                            placeholder="0"
                            onChange={(e) => handleMarkChange(idx, 'theory', e.target.value)}
                            className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-center text-xs font-semibold disabled:bg-slate-100"
                          />
                        </div>
                        <div className="flex-1">
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Practical (25)</label>
                          <input
                            type="text"
                            inputMode="decimal"
                            disabled={isLocked || r.is_absent}
                            value={r.practical}
                            placeholder="0"
                            onChange={(e) => handleMarkChange(idx, 'practical', e.target.value)}
                            className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-center text-xs font-semibold disabled:bg-slate-100"
                          />
                        </div>
                      </>
                    ) : (
                      <div className="flex-1">
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Marks ({maxPerField})
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          disabled={isLocked || r.is_absent}
                          value={r.theory}
                          placeholder="0"
                          onChange={(e) => handleMarkChange(idx, 'theory', e.target.value)}
                          className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-center text-xs font-semibold disabled:bg-slate-100"
                        />
                      </div>
                    )}

                    <div className="w-16">
                      <label className="block text-[10px] font-bold uppercase text-indigo-800 mb-1">Total</label>
                      <div
                        className={cn(
                          'rounded-md border border-slate-300 bg-slate-100 py-1.5 text-center text-xs font-bold',
                          r.is_absent ? 'text-red-600' : 'text-slate-900'
                        )}
                      >
                        {r.is_absent ? 'AB' : r.total || '-'}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {!isLocked && rows.length > 0 && (
        <div className="sticky bottom-3 z-20 rounded-xl border border-slate-200 bg-white/95 backdrop-blur px-4 py-3 shadow-md flex justify-end gap-2">
          <button
            type="button"
            disabled={saveMutation.isPending}
            onClick={() => saveMutation.mutate(false)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200"
          >
            <Save className="h-4 w-4" /> {saveMutation.isPending ? 'Saving...' : 'Save Draft'}
          </button>
          <button
            type="button"
            disabled={saveMutation.isPending}
            onClick={() => {
              if (window.confirm('WARNING: Submitting to HOD will lock these CIE marks for verification. Proceed?')) {
                saveMutation.mutate(true)
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-5 py-2 text-xs font-bold text-white hover:bg-indigo-700"
          >
            <Send className="h-4 w-4" /> Submit to HOD
          </button>
        </div>
      )}
    </div>
  )
}
