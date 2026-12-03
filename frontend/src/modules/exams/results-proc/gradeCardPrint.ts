import type { ExamCourseResultItem, ExamCycle, ExamSemesterResultItem } from '@/types/exams'
import { compareVtuCourseCodes, inferCourseSemester, type CycleCgpaMap } from '../masterLedgerExcel'
import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  renderSignatureBlockHtml,
  renderWatermarkHtml,
  signPrivateAssets,
} from '../printBranding'

export async function printProvisionalGradeCards(params: {
  institutionId: string
  institutionName: string
  cycle: ExamCycle
  batch: ExamSemesterResultItem[]
  courseResults: ExamCourseResultItem[]
  cycleCgpaMap: CycleCgpaMap
}): Promise<void> {
  const { institutionId, institutionName, cycle, batch, courseResults, cycleCgpaMap } = params
  if (batch.length === 0) return

  const branding = await fetchInstitutionBranding(institutionId, institutionName)
  const sigs = await signPrivateAssets([branding.coe_signature_path, branding.principal_signature_path])
  const coeSigUrl = branding.coe_signature_path ? sigs.get(branding.coe_signature_path) : null
  const principalSigUrl = branding.principal_signature_path ? sigs.get(branding.principal_signature_path) : null
  const isRegularCycle = (cycle.cycle_type || 'REGULAR').toUpperCase() === 'REGULAR'
  const cycleTerm = (cycle.term || '').toUpperCase()

  const pages = batch
    .map((sr) => {
      const lines = courseResults
        .filter((c) => c.student_id === sr.student_id)
        .sort(
          (a, b) =>
            inferCourseSemester(a.effective_course_code, a.period_name) -
              inferCourseSemester(b.effective_course_code, b.period_name) ||
            compareVtuCourseCodes(a.effective_course_code, b.effective_course_code)
        )

      let regSem: number | null = null
      if (isRegularCycle) {
        for (const c of lines) {
          const s = inferCourseSemester(c.effective_course_code, c.period_name)
          const ok =
            (cycleTerm === 'ODD' && s % 2 === 1) ||
            (cycleTerm === 'EVEN' && s % 2 === 0) ||
            (cycleTerm !== 'ODD' && cycleTerm !== 'EVEN')
          if (ok && (regSem === null || s > regSem)) regSem = s
        }
      }

      const regularLines =
        isRegularCycle && regSem !== null
          ? lines.filter((c) => inferCourseSemester(c.effective_course_code, c.period_name) === regSem)
          : []
      const arrearLines =
        isRegularCycle && regSem !== null
          ? lines.filter((c) => inferCourseSemester(c.effective_course_code, c.period_name) !== regSem)
          : lines

      const renderCourseRow = (c: ExamCourseResultItem, isArr: boolean) => {
        const grd = (c.grade_code ?? '').trim().toUpperCase()
        const nonCr =
          c.is_online_exempt || grd === 'PP' || grd === 'NP' || grd === 'EX' || Number(c.credits ?? 0) === 0
        return `<tr>
          <td style="font-family:monospace;font-weight:700">${escapeHtml(c.effective_course_code)}${isArr ? '<sup>*</sup>' : ''}</td>
          <td>${escapeHtml(c.course_title)}${c.is_online_exempt ? ' (ONLINE)' : ''}</td>
          <td style="text-align:center">${c.credits}</td>
          <td style="text-align:center">${c.is_online_exempt ? 'EX' : c.cie_marks ?? '—'}</td>
          <td style="text-align:center">${c.is_online_exempt ? 'EX' : nonCr ? '—' : c.see_marks ?? '—'}</td>
          <td style="text-align:center;font-weight:700">${c.is_online_exempt ? 'EX' : c.total_marks ?? '—'}</td>
          <td style="text-align:center;font-weight:700">${escapeHtml(c.grade_code ?? '—')}</td>
          <td style="text-align:center">${nonCr ? '—' : c.grade_point ?? '—'}</td>
          <td style="text-align:center;font-weight:600">${escapeHtml(c.result_status)}</td>
        </tr>`
      }

      const bodyRowsHtml =
        regularLines.length > 0 && arrearLines.length > 0
          ? [
              `<tr style="background:#f1f5f9"><td colspan="9" style="font-weight:700;font-size:10px;text-transform:uppercase">Part A — Regular Examination Subjects (Semester ${regSem})</td></tr>`,
              ...regularLines.map((c) => renderCourseRow(c, false)),
              `<tr style="background:#fffbeb"><td colspan="9" style="font-weight:700;font-size:10px;text-transform:uppercase;color:#92400e">Part B — Arrear / Repeat Subjects Appeared in Same Cycle (*)</td></tr>`,
              ...arrearLines.map((c) => renderCourseRow(c, true)),
            ].join('')
          : lines.map((c) => renderCourseRow(c, !isRegularCycle)).join('')

      const cgpaInfo = cycleCgpaMap[sr.student_id]
      const cgpaText = cgpaInfo && Number(cgpaInfo.cgpa) > 0 ? Number(cgpaInfo.cgpa).toFixed(2) : '—'

      return `<section class="page">
        ${renderWatermarkHtml(branding, 'per-page')}
        <div class="box doc-body">
          ${renderBrandedHeaderHtml(branding, `PROVISIONAL STATEMENT OF GRADES — ${cycle.name} (${cycle.code})`)}
          <table class="info">
            <tr><td class="lbl">USN</td><td><strong>${escapeHtml(sr.student_reg_no)}</strong></td><td class="lbl">Program</td><td>${escapeHtml(sr.program_code)} — ${escapeHtml(sr.program_name)}</td></tr>
            <tr><td class="lbl">Candidate Name</td><td><strong>${escapeHtml(sr.student_name)}</strong></td><td class="lbl">Exam Scope</td><td>${escapeHtml(isRegularCycle && regSem ? `Semester ${regSem} (${cycle.cycle_type})` : `${cycle.cycle_type} Examination`)}</td></tr>
          </table>
          <table>
            <thead>
              <tr>
                <th style="width:95px">Course Code</th>
                <th>Course Title</th>
                <th style="width:44px;text-align:center">Cr.</th>
                <th style="width:48px;text-align:center">CIE</th>
                <th style="width:48px;text-align:center">SEE</th>
                <th style="width:48px;text-align:center">TOT</th>
                <th style="width:44px;text-align:center">GRD</th>
                <th style="width:42px;text-align:center">GP</th>
                <th style="width:68px;text-align:center">Result</th>
              </tr>
            </thead>
            <tbody>${bodyRowsHtml}</tbody>
          </table>
          <div class="meta">
            <span><strong>Cycle Credits:</strong> ${sr.credits_earned} / ${sr.credits_registered}</span>
            <span><strong>Regular SGPA:</strong> ${isRegularCycle ? sr.sgpa.toFixed(2) : '— (N/A)'}</span>
            <span><strong>Updated CGPA:</strong> ${cgpaText}</span>
            <span><strong>Result:</strong> ${escapeHtml(sr.overall_status)}</span>
          </div>
          <p style="font-size:9px;color:#475569;margin-top:6px">
            SGPA is frozen for Regular semester exams (all registered graded credits). CGPA is cumulative (earned passed graded credits only). <sup>*</sup> Arrear / Repeat attempt.
          </p>
          <div class="signatures">
            ${renderSignatureBlockHtml('Verified By', null)}
            ${renderSignatureBlockHtml('Controller of Examinations (COE)', coeSigUrl)}
            ${renderSignatureBlockHtml('Principal', principalSigUrl)}
          </div>
        </div>
      </section>`
    })
    .join('')

  openBrandedPrintWindow({
    title: `${cycle.code} — Provisional Grade Cards`,
    landscape: false,
    branding,
    watermarkMode: 'per-page',
    extraCss: `
      .box { border: 1.5px solid #1e293b; padding: 14px; }
      .info .lbl { background: #f8fafc; font-weight: 600; width: 110px; }
    `,
    bodyHtml: pages,
  })
}
