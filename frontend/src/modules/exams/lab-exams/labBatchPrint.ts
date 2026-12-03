import { supabase } from '@/services/supabase'
import type { ExamCycle } from '@/types/exams'
import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  renderWatermarkHtml,
} from '../printBranding'
import type { LabBatchRow, LabBatchStudentRow, LabCourseOption, LabFacilityRow } from './types'

export async function printLabBatchSheetPdf(params: {
  institutionId: string
  institutionName: string
  cycle: ExamCycle | null
  batch: LabBatchRow
  withMarks: boolean
  lab: LabFacilityRow | undefined
  course: LabCourseOption | undefined
}): Promise<void> {
  const { institutionId, institutionName, cycle, batch, withMarks, lab, course } = params

  const { data, error } = await supabase
    .from('lab_exam_batch_students')
    .select('*')
    .eq('batch_id', batch.id)
    .order('station_number', { ascending: true })
  if (error) throw error

  const list = (data ?? []) as LabBatchStudentRow[]
  const branding = await fetchInstitutionBranding(institutionId, institutionName)

  const thead = withMarks
    ? `<tr>
        <th style="width:36px;text-align:center">Stn</th>
        <th style="width:105px">USN</th>
        <th>Student Name</th>
        <th style="width:52px;text-align:center">Br/Sec</th>
        <th style="width:54px;text-align:center">Write-up (10)</th>
        <th style="width:58px;text-align:center">Exec. (30)</th>
        <th style="width:50px;text-align:center">Viva (10)</th>
        <th style="width:58px;text-align:center">Total (50)</th>
      </tr>`
    : `<tr>
        <th style="width:42px;text-align:center">Station</th>
        <th style="width:110px">USN</th>
        <th>Student Name</th>
        <th style="width:72px;text-align:center">Branch/Sec</th>
        <th style="width:68px;text-align:center">Category</th>
        <th style="width:115px;text-align:center">Candidate Signature</th>
      </tr>`

  const tbody = list
    .map((s) =>
      withMarks
        ? `<tr>
            <td style="text-align:center;font-weight:700">${s.station_number}</td>
            <td style="font-family:monospace;font-weight:700">${escapeHtml(s.usn)}</td>
            <td>${escapeHtml(s.student_name)}</td>
            <td style="text-align:center">${escapeHtml(s.program_code)}${s.section_name ? `/${escapeHtml(s.section_name)}` : ''}</td>
            <td style="text-align:center">${s.attendance_status === 'PRESENT' ? (s.writeup_marks ?? '-') : s.attendance_status.slice(0, 2)}</td>
            <td style="text-align:center">${s.attendance_status === 'PRESENT' ? (s.execution_marks ?? '-') : '-'}</td>
            <td style="text-align:center">${s.attendance_status === 'PRESENT' ? (s.viva_marks ?? '-') : '-'}</td>
            <td style="text-align:center;font-weight:700">${s.attendance_status === 'PRESENT' ? (s.total_see_marks ?? '0') : s.attendance_status}</td>
          </tr>`
        : `<tr>
            <td style="text-align:center;font-weight:700">S-${String(s.station_number).padStart(2, '0')}</td>
            <td style="font-family:monospace;font-weight:700">${escapeHtml(s.usn)}</td>
            <td>${escapeHtml(s.student_name)}</td>
            <td style="text-align:center">${escapeHtml(s.program_code)}${s.section_name ? ` · ${escapeHtml(s.section_name)}` : ''}</td>
            <td style="text-align:center">${escapeHtml(s.registration_category)}</td>
            <td></td>
          </tr>`
    )
    .join('')

  openBrandedPrintWindow({
    title: `${batch.batch_code}_${withMarks ? 'Practical_Marks_Sheet' : 'Batch_Attendance_Sheet'}`,
    landscape: false,
    branding,
    watermarkMode: 'fixed',
    bodyHtml: `
      ${renderWatermarkHtml(branding, 'per-page')}
      ${renderBrandedHeaderHtml(
        branding,
        withMarks
          ? 'PRACTICAL EXAMINATION — AWARD LIST (SEE)'
          : 'PRACTICAL EXAMINATION — BATCH ALLOTMENT & ATTENDANCE SHEET',
        `${cycle?.code ?? ''} · ${batch.course_code} — ${course?.title ?? ''}`
      )}
      <div class="meta">
        <span><strong>Batch:</strong> ${escapeHtml(batch.batch_code)} (${list.length} Candidates)</span>
        <span><strong>Lab:</strong> ${escapeHtml(lab?.lab_code ?? '')} — ${escapeHtml(lab?.lab_name ?? '')}</span>
        <span><strong>Date &amp; Slot:</strong> ${escapeHtml(batch.exam_date)} · ${escapeHtml(batch.session_code)} (${batch.start_time.slice(0, 5)}–${batch.end_time.slice(0, 5)})</span>
      </div>
      <div class="meta" style="margin-top:4px">
        <span><strong>Internal Examiner:</strong> ${escapeHtml(batch.internal_examiner_name || 'TBA')}</span>
        <span><strong>External Examiner:</strong> ${escapeHtml(batch.external_examiner_name || 'TBA')}${batch.external_examiner_college ? ` (${escapeHtml(batch.external_examiner_college)})` : ''}</span>
      </div>
      <table><thead>${thead}</thead><tbody>${tbody}</tbody></table>
      <div class="signatures" style="margin-top:42px">
        <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Internal Examiner<br/><small>${escapeHtml(batch.internal_examiner_name || '')}</small></span></div>
        <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>External Examiner<br/><small>${escapeHtml(batch.external_examiner_name || '')}</small></span></div>
        <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Head of Department / COE</span></div>
      </div>
    `,
  })
}
