import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
} from '@/modules/exams/printBranding'
import { COHORT_OPTIONS, EVENT_TYPE_META, type AcademicCalendarEventRow, type CalendarCohortScope } from './calendarHelpers'

export async function printAcademicCalendarPdf(params: {
  institutionId: string
  institutionName: string
  academicYear: string
  term: string
  cohort: CalendarCohortScope
  plannedWorkingDays: number
  adherencePct: number
  events: AcademicCalendarEventRow[]
}): Promise<void> {
  const branding = await fetchInstitutionBranding(params.institutionId, params.institutionName)
  const cohortLabel = COHORT_OPTIONS.find((c) => c.id === params.cohort)?.label ?? params.cohort

  const rowsHtml = params.events
    .filter((e) => e.status !== 'CANCELLED')
    .map((e, idx) => {
      const typeLabel = EVENT_TYPE_META[e.event_type]?.label ?? e.event_type
      const dateStr =
        e.planned_start_date === e.planned_end_date
          ? e.planned_start_date
          : `${e.planned_start_date} to ${e.planned_end_date}`
      return `
        <tr>
          <td style="text-align:center">${idx + 1}</td>
          <td><strong>${escapeHtml(typeLabel)}</strong></td>
          <td>${escapeHtml(e.title)}</td>
          <td style="font-family:monospace;white-space:nowrap">${escapeHtml(dateStr)}</td>
          <td style="font-family:monospace;text-align:center">${escapeHtml(e.actual_completed_date ?? '—')}</td>
          <td style="text-align:center">${escapeHtml(e.status)}</td>
        </tr>`
    })
    .join('')

  openBrandedPrintWindow({
    title: `Academic_Calendar_${params.academicYear}_${params.term}`,
    landscape: false,
    branding,
    bodyHtml: `
      ${renderBrandedHeaderHtml(
        branding,
        `ACADEMIC CALENDAR — AY ${params.academicYear} (${params.term} TERM)`,
        `${cohortLabel} · Planned Instructional Days: ${params.plannedWorkingDays} · Adherence: ${params.adherencePct}%`
      )}
      <table style="width:100%;border-collapse:collapse;font-size:11px;margin-top:14px">
        <thead>
          <tr style="background:#f1f5f9">
            <th style="border:1px solid #cbd5e1;padding:6px;width:36px">#</th>
            <th style="border:1px solid #cbd5e1;padding:6px;text-align:left;width:130px">Milestone Type</th>
            <th style="border:1px solid #cbd5e1;padding:6px;text-align:left">Activity / Particulars</th>
            <th style="border:1px solid #cbd5e1;padding:6px;text-align:left;width:155px">Planned Dates</th>
            <th style="border:1px solid #cbd5e1;padding:6px;width:90px">Actual Date</th>
            <th style="border:1px solid #cbd5e1;padding:6px;width:85px">Status</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || '<tr><td colspan="6" style="border:1px solid #cbd5e1;padding:12px;text-align:center">No events scheduled</td></tr>'}
        </tbody>
      </table>
      <div style="display:flex;justify-content:space-between;margin-top:46px;font-size:11px;color:#334155">
        <div style="text-align:center;min-width:170px;border-top:1px solid #475569;padding-top:4px">Dean Academics / IQAC</div>
        <div style="text-align:center;min-width:170px;border-top:1px solid #475569;padding-top:4px">Controller of Examinations</div>
        <div style="text-align:center;min-width:170px;border-top:1px solid #475569;padding-top:4px">Principal / Director</div>
      </div>
    `,
  })
}

export async function printExcellenceCertificatePdf(params: {
  institutionId: string
  institutionName: string
  cycleCode: string
  studentName: string
  usn: string
  programCode: string
  sgpa: number | null
  avgCiePct: number | null
  attendancePct: number | null
}): Promise<void> {
  const branding = await fetchInstitutionBranding(params.institutionId, params.institutionName)
  const highlights = [
    params.sgpa !== null ? `SGPA ${params.sgpa.toFixed(2)}` : null,
    params.avgCiePct !== null ? `CIE Average ${params.avgCiePct.toFixed(1)}%` : null,
    params.attendancePct !== null ? `Attendance ${params.attendancePct.toFixed(0)}%` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  openBrandedPrintWindow({
    title: `Certificate_Of_Excellence_${params.usn}`,
    landscape: true,
    branding,
    bodyHtml: `
      <div style="border:6px double #312e81;border-radius:16px;padding:28px 36px;text-align:center;min-height:520px;display:flex;flex-direction:column;justify-content:space-between">
        <div>
          ${renderBrandedHeaderHtml(branding, 'CERTIFICATE OF ACADEMIC EXCELLENCE', `Exam Cycle: ${params.cycleCode}`)}
        </div>
        <div style="margin:24px auto;max-width:720px">
          <p style="font-size:14px;color:#475569;margin:0 0 10px">This Commendation is proudly presented to</p>
          <h2 style="font-size:30px;font-weight:800;color:#1e1b4b;margin:0 0 6px">${escapeHtml(params.studentName)}</h2>
          <p style="font-family:monospace;font-size:14px;font-weight:700;color:#4338ca;margin:0 0 18px">
            USN: ${escapeHtml(params.usn)} · Department / Program: ${escapeHtml(params.programCode)}
          </p>
          <p style="font-size:14px;color:#1e293b;line-height:1.65;margin:0 0 16px">
            in recognition of outstanding scholastic achievement, consistent academic discipline, and exemplary
            outcome attainment during <strong>${escapeHtml(params.cycleCode)}</strong>.
          </p>
          ${
            highlights
              ? `<div style="display:inline-block;padding:8px 18px;border-radius:999px;background:#eef2ff;border:1px solid #c7d2fe;color:#312e81;font-weight:700;font-size:12px">${escapeHtml(highlights)}</div>`
              : ''
          }
        </div>
        <div style="display:flex;justify-content:space-between;margin-top:28px;font-size:12px;color:#334155">
          <div style="text-align:center;min-width:180px;border-top:1px solid #475569;padding-top:6px">Head of Department</div>
          <div style="text-align:center;min-width:180px;border-top:1px solid #475569;padding-top:6px">Controller of Examinations</div>
          <div style="text-align:center;min-width:180px;border-top:1px solid #475569;padding-top:6px">Principal / Director</div>
        </div>
      </div>
    `,
  })
}
