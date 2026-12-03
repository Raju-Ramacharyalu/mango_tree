import type { ExamCycle } from '@/types/exams'
import type { StudentFrontOfficeRecord } from '@/types/frontOffice'
import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  renderWatermarkHtml,
  signStudentPhotosWithFallback,
} from '@/modules/exams/printBranding'
import { computeOdeFeeBreakdown, computeSummerFeeBreakdown, type FailedCourseCandidate } from './types'

export async function printSpecialCycleApplicationForm(params: {
  institutionId: string
  institutionName?: string
  mode: 'SUMMER' | 'ODE'
  activeAcademicYear: string
  activeSpecialCycle: ExamCycle | null
  student: StudentFrontOfficeRecord
  pickedCourses: FailedCourseCandidate[]
  odeAttemptChoice: Record<string, number>
  utrRef: string
}): Promise<void> {
  const {
    institutionId,
    institutionName,
    mode,
    activeAcademicYear,
    activeSpecialCycle,
    student,
    pickedCourses,
    odeAttemptChoice,
    utrRef,
  } = params

  if (pickedCourses.length === 0) return

  const branding = await fetchInstitutionBranding(institutionId, institutionName)
  const photoMap = await signStudentPhotosWithFallback(institutionId, [
    {
      key: student.id,
      photo_url: student.photo_url,
      registration_number: student.registration_number,
      admission_number: student.admission_number,
    },
  ])
  const photoSrc = photoMap.get(student.id) ?? null
  const feeTotal =
    mode === 'SUMMER'
      ? computeSummerFeeBreakdown(pickedCourses).total
      : computeOdeFeeBreakdown(
          pickedCourses.map((c) => ({ attemptNum: odeAttemptChoice[c.course_id] ?? (c.priorOdeAttempts >= 1 ? 2 : 1) }))
        ).total

  const rowsHtml = pickedCourses
    .map((c, idx) => {
      const att = odeAttemptChoice[c.course_id] ?? (c.priorOdeAttempts >= 1 ? 2 : 1)
      const ruleText = mode === 'SUMMER' ? c.summerRuleLabel : att === 1 ? 'Attempt 1 (₹6,000)' : 'Attempt 2+ (₹3,000)'
      return `<tr>
        <td style="text-align:center">${idx + 1}</td>
        <td style="font-family:monospace;font-weight:700">${escapeHtml(c.course_code)}</td>
        <td>${escapeHtml(c.course_title)}</td>
        <td>${escapeHtml(ruleText)}</td>
        <td style="text-align:center">Applied</td>
      </tr>`
    })
    .join('')

  openBrandedPrintWindow({
    title: `${student.registration_number}_${mode}_Application`,
    landscape: false,
    branding,
    watermarkMode: 'per-page',
    bodyHtml: `<section class="page">
      ${renderWatermarkHtml(branding, 'per-page')}
      <div class="doc-body" style="border:1.5px solid #1e293b;padding:14px">
        ${renderBrandedHeaderHtml(
          branding,
          mode === 'SUMMER'
            ? `SUMMER SEMESTER APPLICATION FORM — ${activeSpecialCycle?.code ?? activeAcademicYear}`
            : `ON-DEMAND EXAMINATION (ODE) APPLICATION — ${activeSpecialCycle?.code ?? activeAcademicYear}`
        )}
        <table>
          <thead><tr><th>USN</th><th>Student Name</th><th>Branch / Sem</th><th style="width:95px;text-align:center">Photo</th></tr></thead>
          <tbody>
            <tr>
              <td style="font-family:monospace;font-weight:700">${escapeHtml(student.registration_number)}</td>
              <td><strong>${escapeHtml(student.full_name)}</strong></td>
              <td>${escapeHtml(student.program_code)} · Sem ${student.current_sem}</td>
              <td style="text-align:center">${photoSrc ? `<img src="${escapeHtml(photoSrc)}" style="width:66px;height:82px;object-fit:cover" alt="" />` : 'Photo Pending'}</td>
            </tr>
          </tbody>
        </table>
        <table>
          <thead><tr><th style="width:36px">Sl.</th><th style="width:100px">Course Code</th><th>Course Title</th><th>Rule / Attempt</th><th style="width:76px;text-align:center">Status</th></tr></thead>
          <tbody>
            ${rowsHtml}
            <tr style="font-weight:700;background:#f8fafc"><td colspan="3" style="text-align:right">Total Payable</td><td colspan="2" style="text-align:center">₹${feeTotal.toLocaleString('en-IN')}${utrRef.trim() ? ` · UTR: ${escapeHtml(utrRef.trim().toUpperCase())}` : ''}</td></tr>
          </tbody>
        </table>
        <div class="signatures" style="margin-top:34px">
          <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Signature of Student</span></div>
          <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Department Coordinator / HOD</span></div>
        </div>
      </div>
    </section>`,
  })
}
