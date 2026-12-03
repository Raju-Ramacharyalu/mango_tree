import type { StudentPortalSnapshot } from '@/types/operations'
import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  renderSignatureBlockHtml,
  renderWatermarkHtml,
  signPrivateAssets,
} from '@/modules/exams/printBranding'
import { fmtPortalSession, isNonCreditGrade, type SemesterResultGroup } from './types'

export async function printStudentHallTicket(params: {
  institutionId: string
  institutionName: string
  snapshot: StudentPortalSnapshot
  signedPhotoUrl: string | null
}): Promise<void> {
  const { institutionId, institutionName, snapshot, signedPhotoUrl } = params
  const htCycle = snapshot.upcoming_cycle ?? snapshot.cycle
  if (!snapshot.student || !snapshot.hall_ticket || !htCycle) return

  const branding = await fetchInstitutionBranding(institutionId, institutionName)
  const sigMap = await signPrivateAssets([branding.coe_signature_path, branding.principal_signature_path])
  const coeSig = branding.coe_signature_path ? (sigMap.get(branding.coe_signature_path) ?? null) : null
  const prinSig = branding.principal_signature_path ? (sigMap.get(branding.principal_signature_path) ?? null) : null
  const courses = (snapshot.registered_courses ?? []).filter((c) => !c.is_online_exempt && !c.is_cie_only)

  openBrandedPrintWindow({
    title: `Hall_Ticket_${snapshot.student.registration_number}_${htCycle.code}`,
    landscape: false,
    branding,
    watermarkMode: 'per-page',
    bodyHtml: `<section class="page">
      ${renderWatermarkHtml(branding, 'per-page')}
      <div class="doc-body" style="border:1.5px solid #1e293b;padding:14px">
        ${renderBrandedHeaderHtml(
          branding,
          `PROVISIONAL ADMISSION / HALL TICKET — ${htCycle.code}`,
          `${htCycle.name} (${htCycle.cycle_type})`
        )}
        <div style="display:flex;justify-content:space-between;gap:12px;margin-bottom:10px">
          <table style="flex:1;margin:0">
            <tbody>
              <tr><th style="width:120px">USN</th><td style="font-family:monospace;font-weight:700">${escapeHtml(snapshot.student.registration_number)}</td></tr>
              <tr><th>Student Name</th><td><strong>${escapeHtml(snapshot.student.full_name)}</strong></td></tr>
              <tr><th>Program / Sem</th><td>${escapeHtml(snapshot.student.program_code)} — ${escapeHtml(snapshot.upcoming_cycle ? `Sem ${snapshot.student.current_sem}` : (snapshot.cycle?.semester_label || `Sem ${snapshot.student.current_sem}`))}</td></tr>
              <tr><th>Ticket / Code</th><td style="font-family:monospace">${escapeHtml(snapshot.hall_ticket.ticket_number)} · ${escapeHtml(snapshot.hall_ticket.verification_code)}</td></tr>
            </tbody>
          </table>
          <div style="width:88px;height:106px;border:1px solid #475569;display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0">
            ${signedPhotoUrl ? `<img src="${escapeHtml(signedPhotoUrl)}" style="width:100%;height:100%;object-fit:cover" alt="" />` : '<span style="font-size:9px;color:#64748b">PHOTO</span>'}
          </div>
        </div>
        <table>
          <thead>
            <tr><th style="width:32px">Sl.</th><th style="width:92px">Code</th><th>Course Title</th><th style="width:84px">Date</th><th style="width:126px">Session &amp; Time</th><th style="width:74px">Room/Seat</th></tr>
          </thead>
          <tbody>
            ${courses
              .map(
                (c, idx) => `<tr>
                  <td style="text-align:center">${idx + 1}</td>
                  <td style="font-family:monospace;font-weight:700">${escapeHtml(c.course_code)}</td>
                  <td>${escapeHtml(c.course_title)}</td>
                  <td style="text-align:center">${escapeHtml(c.exam_date || 'TBA')}</td>
                  <td style="text-align:center">${escapeHtml(fmtPortalSession(c.session_code, c.start_time, c.end_time))}</td>
                  <td style="text-align:center">${escapeHtml(c.room_number ? `${c.room_number} / ${c.seat_label ?? ''}` : 'TBA')}</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
        <div class="signatures">
          <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Signature of Candidate</span></div>
          ${renderSignatureBlockHtml('Controller of Examinations', coeSig)}
          ${renderSignatureBlockHtml('Principal', prinSig)}
        </div>
      </div>
    </section>`,
  })
}

export async function printStudentCycleStatement(params: {
  institutionId: string
  institutionName: string
  snapshot: StudentPortalSnapshot
}): Promise<void> {
  const { institutionId, institutionName, snapshot } = params
  if (!snapshot.student || !snapshot.cycle) return
  const results = snapshot.course_results ?? []
  if (results.length === 0) return

  const branding = await fetchInstitutionBranding(institutionId, institutionName)
  const sigMap = await signPrivateAssets([branding.coe_signature_path])
  const coeSig = branding.coe_signature_path ? (sigMap.get(branding.coe_signature_path) ?? null) : null

  const regularRows = results.filter((r) => !r.is_arrear)
  const arrearRows = results.filter((r) => Boolean(r.is_arrear))
  const gradeCardSemLabel = snapshot.cycle.semester_label || `${snapshot.cycle.cycle_type} Examination`

  const renderRow = (r: (typeof results)[number]) => {
    const nonCr = isNonCreditGrade(r.grade_code, Number(r.credits ?? 0))
    const seeDisp = nonCr ? '—' : r.see_marks ?? '—'
    const isFail = !['PASS', 'EXEMPT'].includes(r.result_status)
    return `<tr>
      <td style="font-family:monospace;font-weight:700">${escapeHtml(r.course_code)}${r.is_arrear ? '<sup>*</sup>' : ''}</td>
      <td>${escapeHtml(r.course_title)}${r.is_arrear ? ` <span style="font-size:9px;color:#92400e;font-weight:600">(Sem ${r.course_semester ?? ''} Arrear)</span>` : ''}${r.is_graced ? ` <span style="font-size:9px;color:#065f46">[G+${r.grace_marks_added ?? 0}]</span>` : ''}</td>
      <td style="text-align:center">${r.credits}</td>
      <td style="text-align:center">${r.cie_marks ?? '—'}</td>
      <td style="text-align:center">${seeDisp}</td>
      <td style="text-align:center;font-weight:700">${r.total_marks ?? '—'}</td>
      <td style="text-align:center;font-weight:700;${isFail ? 'color:#b91c1c' : ''}">${escapeHtml(r.grade_code ?? '—')}</td>
      <td style="text-align:center;font-weight:600;${isFail ? 'color:#b91c1c' : ''}">${escapeHtml(r.result_status)}</td>
    </tr>`
  }

  const tbodySections: string[] = []
  if (regularRows.length > 0 && arrearRows.length > 0) {
    tbodySections.push(
      `<tr style="background:#f1f5f9"><td colspan="8" style="font-weight:700;font-size:10px;text-transform:uppercase;color:#1e293b">Part A — Regular Examination Subjects (Semester ${regularRows[0].course_semester ?? ''})</td></tr>`
    )
    tbodySections.push(...regularRows.map(renderRow))
    tbodySections.push(
      `<tr style="background:#fffbeb"><td colspan="8" style="font-weight:700;font-size:10px;text-transform:uppercase;color:#92400e">Part B — Arrear / Repeat Subjects Appeared in Same Cycle (*)</td></tr>`
    )
    tbodySections.push(...arrearRows.map(renderRow))
  } else {
    tbodySections.push(...results.map(renderRow))
  }

  openBrandedPrintWindow({
    title: `Grade_Statement_${snapshot.student.registration_number}_${snapshot.cycle.code}`,
    landscape: false,
    branding,
    watermarkMode: 'per-page',
    bodyHtml: `<section class="page">
      ${renderWatermarkHtml(branding, 'per-page')}
      <div class="doc-body" style="border:1.5px solid #1e293b;padding:14px">
        ${renderBrandedHeaderHtml(
          branding,
          `PROVISIONAL STATEMENT OF GRADES — ${snapshot.cycle.name} (${snapshot.cycle.code})`,
          `Academic Year: ${snapshot.cycle.academic_year}`
        )}
        <table style="margin-bottom:10px">
          <tbody>
            <tr>
              <th style="width:110px">Candidate Name</th>
              <td><strong>${escapeHtml(snapshot.student.full_name)}</strong></td>
              <th style="width:95px">USN</th>
              <td style="font-family:monospace;font-weight:700">${escapeHtml(snapshot.student.registration_number)}</td>
            </tr>
            <tr>
              <th>Program / Branch</th>
              <td>${escapeHtml(snapshot.student.program_code ?? '')}${snapshot.student.program_name ? ` — ${escapeHtml(snapshot.student.program_name)}` : ''}</td>
              <th>Exam Semester</th>
              <td><strong>${escapeHtml(gradeCardSemLabel)}</strong></td>
            </tr>
          </tbody>
        </table>
        <table>
          <thead>
            <tr><th style="width:98px">Course Code</th><th>Course Title</th><th style="width:38px;text-align:center">Cr</th><th style="width:42px;text-align:center">CIE</th><th style="width:42px;text-align:center">SEE</th><th style="width:46px;text-align:center">Total</th><th style="width:44px;text-align:center">Grade</th><th style="width:62px;text-align:center">Result</th></tr>
          </thead>
          <tbody>
            ${tbodySections.join('')}
          </tbody>
        </table>
        ${
          snapshot.semester_result
            ? `<div class="meta">
                <span><strong>Cycle Credits:</strong> ${snapshot.semester_result.credits_earned} / ${snapshot.semester_result.credits_registered}</span>
                <span><strong>Regular SGPA:</strong> ${(snapshot.cycle.cycle_type || 'REGULAR').toUpperCase() === 'REGULAR' ? Number(snapshot.semester_result.sgpa).toFixed(2) : '— (N/A)'}</span>
                <span><strong>Updated CGPA:</strong> ${snapshot.consolidated_summary && snapshot.consolidated_summary.total_courses > 0 ? Number(snapshot.consolidated_summary.cgpa).toFixed(2) : '—'}</span>
                <span><strong>Cycle Result:</strong> ${escapeHtml(snapshot.semester_result.overall_status)}</span>
              </div>`
            : ''
        }
        <p style="font-size:9.5px;color:#475569;margin-top:8px">
          <sup>*</sup> Denotes Arrear / Supplementary / Summer / Repeat subject appeared in this Examination Cycle.
          '—' in SEE denotes CIE-only mandatory non-credit course (PP/NP).
        </p>
        <div class="signatures">
          <div class="sig-col"></div>
          ${renderSignatureBlockHtml('Controller of Examinations', coeSig)}
        </div>
      </div>
    </section>`,
  })
}

export async function printStudentConsolidatedTranscript(params: {
  institutionId: string
  institutionName: string
  snapshot: StudentPortalSnapshot
  semesterGroups: SemesterResultGroup[]
}): Promise<void> {
  const { institutionId, institutionName, snapshot, semesterGroups } = params
  if (!snapshot.student || semesterGroups.length === 0) return

  const branding = await fetchInstitutionBranding(institutionId, institutionName)
  const sigMap = await signPrivateAssets([branding.coe_signature_path])
  const coeSig = branding.coe_signature_path ? (sigMap.get(branding.coe_signature_path) ?? null) : null

  const sectionsHtml = semesterGroups
    .map(
      (grp) => `
      <div style="margin-bottom:12px">
        <div style="background:#f1f5f9;border:1px solid #475569;border-bottom:none;padding:4px 8px;display:flex;justify-content:space-between;font-weight:700;font-size:10.5px">
          <span>SEMESTER ${grp.semNumber}</span>
          <span>Credits: ${grp.crEarn}/${grp.crReg} · Marks: ${grp.marksObt}/${grp.marksMax} (${grp.pct.toFixed(2)}%) · SGPA: ${grp.sgpa.toFixed(2)} · ${grp.status}</span>
        </div>
        <table style="margin-bottom:0">
          <thead>
            <tr><th style="width:96px">Course Code</th><th>Course Title</th><th style="width:36px;text-align:center">Cr</th><th style="width:40px;text-align:center">CIE</th><th style="width:40px;text-align:center">SEE</th><th style="width:44px;text-align:center">Tot</th><th style="width:42px;text-align:center">Grd</th><th style="width:82px;text-align:center">Cycle</th></tr>
          </thead>
          <tbody>
            ${grp.items
              .map((r) => {
                const nonCr = isNonCreditGrade(r.grade_code, Number(r.credits ?? 0))
                const isFail = !['PASS', 'EXEMPT'].includes(r.result_status)
                return `<tr>
                  <td style="font-family:monospace;font-weight:700">${escapeHtml(r.course_code)}${r.is_reattempt ? '<sup>*</sup>' : ''}</td>
                  <td>${escapeHtml(r.course_title)}</td>
                  <td style="text-align:center">${r.credits}</td>
                  <td style="text-align:center">${r.cie_marks ?? '—'}</td>
                  <td style="text-align:center">${nonCr ? '—' : r.see_marks ?? '—'}</td>
                  <td style="text-align:center;font-weight:700">${r.total_marks ?? '—'}</td>
                  <td style="text-align:center;font-weight:700;${isFail ? 'color:#b91c1c' : ''}">${escapeHtml(r.grade_code ?? r.result_status)}</td>
                  <td style="text-align:center;font-family:monospace;font-size:9.5px">${escapeHtml(r.latest_cycle_code)}</td>
                </tr>`
              })
              .join('')}
          </tbody>
        </table>
      </div>`
    )
    .join('')

  openBrandedPrintWindow({
    title: `Consolidated_Results_${snapshot.student.registration_number}`,
    landscape: false,
    branding,
    watermarkMode: 'fixed',
    bodyHtml: `
      ${renderBrandedHeaderHtml(branding, 'CONSOLIDATED PROVISIONAL RESULT SUMMARY (LATEST ATTEMPTS)')}
      <table style="margin-bottom:10px">
        <tbody>
          <tr>
            <th style="width:110px">Candidate Name</th>
            <td><strong>${escapeHtml(snapshot.student.full_name)}</strong></td>
            <th style="width:90px">USN</th>
            <td style="font-family:monospace;font-weight:700">${escapeHtml(snapshot.student.registration_number)}</td>
          </tr>
          <tr>
            <th>Program / Branch</th>
            <td>${escapeHtml(snapshot.student.program_code ?? '')}${snapshot.student.program_name ? ` — ${escapeHtml(snapshot.student.program_name)}` : ''}</td>
            <th>Cumulative</th>
            <td><strong>CGPA: ${Number(snapshot.consolidated_summary?.cgpa ?? 0).toFixed(2)} · Cr: ${snapshot.consolidated_summary?.credits_earned ?? 0}/${snapshot.consolidated_summary?.credits_attempted ?? 0} · Backlogs: ${snapshot.consolidated_summary?.active_backlogs ?? 0}</strong></td>
          </tr>
        </tbody>
      </table>
      ${sectionsHtml}
      <p style="font-size:9.5px;color:#475569">
        <sup>*</sup> Indicates latest attempt cleared/taken in an Arrear / Supplementary / Summer / ODE examination.
      </p>
      <div class="signatures">
        <div class="sig-col"></div>
        ${renderSignatureBlockHtml('Controller of Examinations', coeSig)}
      </div>
    `,
  })
}
