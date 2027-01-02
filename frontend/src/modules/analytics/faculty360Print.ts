import type { FacultyStaff360Response } from '@/types/analytics'
import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  signPrivateAssets,
} from '@/modules/exams/printBranding'
import {
  RND_TYPE_META,
  STAFF_CATEGORY_BADGES,
  summarizeLeaveLogs,
  summarizeRemunerationBills,
  summarizeResearchRecords,
  summarizeTeachingDelivery,
} from './faculty360Helpers'

export async function printFaculty360DossierPdf(params: {
  institutionId: string
  institutionName: string
  dossier: FacultyStaff360Response
  signedPhotoUrl?: string | null
  reportTitle?: string
}): Promise<void> {
  const { institutionId, institutionName, dossier, reportTitle } = params
  const staff = dossier.staff
  if (!dossier.found || !staff) return

  const branding = await fetchInstitutionBranding(institutionId, institutionName)

  let photoUrl = params.signedPhotoUrl ?? null
  if (!photoUrl && staff.photo_url?.trim()) {
    const map = await signPrivateAssets([staff.photo_url.trim()], 300)
    photoUrl = map.get(staff.photo_url.trim()) ?? null
  }

  const allocations = dossier.allocations ?? []
  const iaDuties = dossier.ia_duties ?? []
  const seeNominations = dossier.see_nominations ?? []
  const invigDuties = dossier.invigilation_duties ?? []
  const evalDuties = dossier.evaluation_duties ?? []
  const remBills = dossier.remuneration_bills ?? []
  const leaves = dossier.leave_logs ?? []
  const mentoring = dossier.mentoring_plans ?? []
  const researchRecords = dossier.research_records ?? []
  const qbank = dossier.qbank_summary ?? { total: 0, approved: 0, submitted: 0, courses_count: 0 }

  const teachMetrics = summarizeTeachingDelivery(allocations)
  const remMetrics = summarizeRemunerationBills(remBills)
  const leaveMetrics = summarizeLeaveLogs(leaves)
  const rndMetrics = summarizeResearchRecords(researchRecords)
  const totalScriptsEvaluated = evalDuties.reduce((s, d) => s + Number(d.assigned_scripts_count || 0), 0)
  const catMeta = STAFF_CATEGORY_BADGES[staff.staff_category] ?? STAFF_CATEGORY_BADGES.TEACHING

  const allocRows = allocations
    .map(
      (a) => `<tr>
        <td style="border:1px solid #cbd5e1;padding:5px">${escapeHtml(a.academic_year)} (${escapeHtml(a.term)})</td>
        <td style="border:1px solid #cbd5e1;padding:5px"><strong>${escapeHtml(a.course_code)}</strong> — ${escapeHtml(a.course_title)}</td>
        <td style="border:1px solid #cbd5e1;padding:5px">${escapeHtml(a.program_code)} · S${a.semester_number} · ${escapeHtml(a.section_name)}</td>
        <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${a.sessions_logged} (${a.hours_logged}h)</td>
        <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${a.lesson_topics_total > 0 ? `${a.lesson_topics_completed}/${a.lesson_topics_total}` : '—'}</td>
        <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${escapeHtml(a.cie_status ?? '—')}</td>
      </tr>`
    )
    .join('')

  const rndRows = researchRecords
    .filter((r) => r.verification_status !== 'REJECTED')
    .map(
      (r) => `<tr>
        <td style="border:1px solid #cbd5e1;padding:5px">${escapeHtml(RND_TYPE_META[r.record_type]?.label ?? r.record_type)}</td>
        <td style="border:1px solid #cbd5e1;padding:5px"><strong>${escapeHtml(r.title)}</strong>${r.doi_or_ref ? `<br/><span style="color:#475569;font-size:9px">Ref: ${escapeHtml(r.doi_or_ref)}</span>` : ''}</td>
        <td style="border:1px solid #cbd5e1;padding:5px">${escapeHtml(r.venue_or_agency ?? '—')}</td>
        <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${escapeHtml(r.indexing_or_level ?? '—')}</td>
        <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${escapeHtml(r.academic_year ?? r.event_date ?? '—')}</td>
        <td style="border:1px solid #cbd5e1;padding:5px;text-align:center">${escapeHtml(r.verification_status)}</td>
      </tr>`
    )
    .join('')

  const examSummaryHtml = `
    <table style="width:100%;border-collapse:collapse;font-size:10px;margin-top:6px">
      <thead>
        <tr style="background:#f1f5f9">
          <th style="border:1px solid #cbd5e1;padding:5px">IA QP Sets</th>
          <th style="border:1px solid #cbd5e1;padding:5px">BOE / SEE Nominations</th>
          <th style="border:1px solid #cbd5e1;padding:5px">Invigilation Duties</th>
          <th style="border:1px solid #cbd5e1;padding:5px">Evaluation Duties</th>
          <th style="border:1px solid #cbd5e1;padding:5px">Scripts Evaluated</th>
          <th style="border:1px solid #cbd5e1;padding:5px">QBank Approved / Total</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;font-weight:700">${iaDuties.length}</td>
          <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;font-weight:700">${seeNominations.length}</td>
          <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;font-weight:700">${invigDuties.length}</td>
          <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;font-weight:700">${evalDuties.length}</td>
          <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;font-weight:700">${totalScriptsEvaluated}</td>
          <td style="border:1px solid #cbd5e1;padding:6px;text-align:center;font-weight:700">${qbank.approved} / ${qbank.total}</td>
        </tr>
      </tbody>
    </table>`

  const remSectionHtml = dossier.can_view_finance
    ? `<h3 style="margin:14px 0 4px;font-size:11px;text-transform:uppercase;color:#1e1b4b">Remuneration &amp; Settlements</h3>
       <p style="font-size:10px;margin:0 0 6px;color:#334155">
         Total Bills: <strong>${remMetrics.totalBills}</strong> · Net Payable: <strong>₹${remMetrics.totalNet.toLocaleString('en-IN')}</strong> · Paid: <strong>₹${remMetrics.paidNet.toLocaleString('en-IN')}</strong> · Pending: <strong>₹${remMetrics.pendingNet.toLocaleString('en-IN')}</strong>
       </p>`
    : ''

  openBrandedPrintWindow({
    title: `Faculty_360_${staff.employee_code}`,
    landscape: false,
    branding,
    bodyHtml: `
      ${renderBrandedHeaderHtml(
        branding,
        reportTitle || 'FACULTY / STAFF 360° LONGITUDINAL DOSSIER',
        `${staff.employee_code} · ${staff.designation} · ${staff.department_label}`
      )}
      <div style="margin:10px 0;padding:10px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:10.5px">
        <div style="display:flex;align-items:center;gap:12px">
          ${
            photoUrl
              ? `<img src="${escapeHtml(photoUrl)}" style="width:56px;height:68px;object-fit:cover;object-position:top;border-radius:6px;border:1px solid #cbd5e1" alt="" />`
              : ''
          }
          <div>
            <div style="font-size:14px;font-weight:800;color:#0f172a">${escapeHtml(staff.full_name)}</div>
            <div style="margin-top:2px;color:#334155">
              <strong>Employee ID:</strong> ${escapeHtml(staff.employee_code)} &nbsp;|&nbsp;
              <strong>Category:</strong> ${escapeHtml(catMeta.label)} &nbsp;|&nbsp;
              <strong>Status:</strong> ${staff.is_active ? 'ACTIVE' : 'INACTIVE'}
            </div>
            <div style="margin-top:2px;color:#475569">
              <strong>Department:</strong> ${escapeHtml(staff.department_label)} &nbsp;|&nbsp;
              <strong>Email:</strong> ${escapeHtml(staff.email || 'N/A')} &nbsp;|&nbsp;
              <strong>Phone:</strong> ${escapeHtml(staff.phone || 'N/A')}
            </div>
          </div>
        </div>
        <div style="text-align:right;white-space:nowrap">
          <div><strong>Sections Handled:</strong> ${teachMetrics.totalSections}</div>
          <div><strong>R&amp;D / FDPs:</strong> ${rndMetrics.total} (${rndMetrics.verified} verified)</div>
          <div><strong>Mentored Students:</strong> ${mentoring.length}</div>
          <div><strong>Leave Days Recorded:</strong> ${leaveMetrics.totalDays}d (${leaveMetrics.entries})</div>
        </div>
      </div>

      <h3 style="margin:12px 0 4px;font-size:11px;text-transform:uppercase;color:#1e1b4b">Teaching Load &amp; Academic Delivery (${allocations.length})</h3>
      ${
        allocations.length === 0
          ? '<p style="font-size:10px;color:#64748b">No classroom section allocations recorded.</p>'
          : `<table style="width:100%;border-collapse:collapse;font-size:10px">
              <thead>
                <tr style="background:#f1f5f9">
                  <th style="border:1px solid #cbd5e1;padding:5px;text-align:left">AY / Term</th>
                  <th style="border:1px solid #cbd5e1;padding:5px;text-align:left">Course</th>
                  <th style="border:1px solid #cbd5e1;padding:5px;text-align:left">Class</th>
                  <th style="border:1px solid #cbd5e1;padding:5px">Sessions (Hrs)</th>
                  <th style="border:1px solid #cbd5e1;padding:5px">Lesson Plan</th>
                  <th style="border:1px solid #cbd5e1;padding:5px">CIE</th>
                </tr>
              </thead>
              <tbody>${allocRows}</tbody>
            </table>`
      }

      <h3 style="margin:14px 0 4px;font-size:11px;text-transform:uppercase;color:#1e1b4b">R&amp;D, Publications, Patents, Grants &amp; FDPs (${rndMetrics.total})</h3>
      ${
        rndMetrics.total === 0
          ? '<p style="font-size:10px;color:#64748b">No R&amp;D or FDP records logged yet.</p>'
          : `<table style="width:100%;border-collapse:collapse;font-size:10px">
              <thead>
                <tr style="background:#f1f5f9">
                  <th style="border:1px solid #cbd5e1;padding:5px;text-align:left">Type</th>
                  <th style="border:1px solid #cbd5e1;padding:5px;text-align:left">Title &amp; Reference</th>
                  <th style="border:1px solid #cbd5e1;padding:5px;text-align:left">Venue / Agency</th>
                  <th style="border:1px solid #cbd5e1;padding:5px">Index / Level</th>
                  <th style="border:1px solid #cbd5e1;padding:5px">AY / Date</th>
                  <th style="border:1px solid #cbd5e1;padding:5px">Status</th>
                </tr>
              </thead>
              <tbody>${rndRows}</tbody>
            </table>`
      }

      <h3 style="margin:14px 0 4px;font-size:11px;text-transform:uppercase;color:#1e1b4b">Examination &amp; COE Track Record</h3>
      ${examSummaryHtml}
      ${remSectionHtml}
    `,
  })
}
