import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  signStudentPhotosWithFallback,
} from '@/modules/exams/printBranding'
import {
  ACHIEVEMENT_CATEGORY_META,
  PO_SHORT_MAP,
  type StudentCareerCopoResponse,
} from './careerCopoHelpers'

export async function printStudentVerifiedTalentSheetPdf(params: {
  institutionId: string
  institutionName: string
  data: StudentCareerCopoResponse
  signedPhotoUrl?: string | null
}): Promise<void> {
  const { institutionId, institutionName, data } = params
  const stu = data.student
  if (!data.found || !stu) return

  const branding = await fetchInstitutionBranding(institutionId, institutionName)

  let photoUrl = params.signedPhotoUrl ?? null
  if (!photoUrl) {
    const map = await signStudentPhotosWithFallback(institutionId, [
      {
        key: stu.id,
        photo_url: stu.photo_url,
        registration_number: stu.registration_number,
        admission_number: stu.admission_number,
      },
    ])
    photoUrl = map.get(stu.id) ?? null
  }

  const acad = data.academic_summary ?? {
    cgpa: 0,
    passed_courses: 0,
    active_backlogs: 0,
    courses_mapped_to_po: 0,
  }
  const cp = data.career_profile
  const pos = data.po_competencies ?? []
  const achievements = data.achievements ?? []
  const trajectory = data.semester_trajectory ?? []

  const poBarsHtml =
    pos.length === 0
      ? '<p style="font-size:9.5px;color:#64748b">CO-PO competency scores populate automatically once published CIE / SEE results are mapped to course outcomes.</p>'
      : `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px 12px">
          ${pos
            .map((p) => {
              const short = PO_SHORT_MAP.get(p.outcome_code) || p.outcome_code
              const barColor = p.score_pct >= 75 ? '#059669' : p.score_pct >= 60 ? '#4f46e5' : '#d97706'
              return `<div style="font-size:9px">
                <div style="display:flex;justify-content:space-between;margin-bottom:2px">
                  <span><strong>${escapeHtml(p.outcome_code)}</strong> · ${escapeHtml(short)}</span>
                  <span style="font-weight:800;color:${barColor}">${p.score_pct}%</span>
                </div>
                <div style="height:6px;background:#e2e8f0;border-radius:99px;overflow:hidden">
                  <div style="width:${Math.min(100, Math.max(4, p.score_pct))}%;height:100%;background:${barColor}"></div>
                </div>
                <div style="font-size:7.5px;color:#64748b;margin-top:1px">${p.courses_count} course(s)${p.verified_evidence_count > 0 ? ` · ${p.verified_evidence_count} verified proof` : ''}</div>
              </div>`
            })
            .join('')}
        </div>`

  const achHtml =
    achievements.length === 0
      ? '<p style="font-size:9.5px;color:#64748b">No projects, internships, or certifications recorded yet.</p>'
      : `<table style="width:100%;border-collapse:collapse;font-size:9.5px">
          <thead>
            <tr style="background:#f1f5f9">
              <th style="border:1px solid #cbd5e1;padding:4px 5px;text-align:left">Sem / Type</th>
              <th style="border:1px solid #cbd5e1;padding:4px 5px;text-align:left">Title, Organization &amp; Outcome</th>
              <th style="border:1px solid #cbd5e1;padding:4px 5px;text-align:left">POs &amp; Skills</th>
              <th style="border:1px solid #cbd5e1;padding:4px 5px;text-align:center">Verification</th>
            </tr>
          </thead>
          <tbody>
            ${achievements
              .slice(0, 14)
              .map((a) => {
                const catLabel = ACHIEVEMENT_CATEGORY_META[a.category]?.label ?? a.category
                const badgeStyle =
                  a.verification_status === 'VERIFIED'
                    ? 'background:#dcfce7;color:#166534;font-weight:800'
                    : 'background:#f1f5f9;color:#475569'
                return `<tr>
                  <td style="border:1px solid #cbd5e1;padding:4px 5px;white-space:nowrap"><strong>Sem ${a.semester_number}</strong><br/><span style="color:#475569;font-size:8.5px">${escapeHtml(catLabel)}</span></td>
                  <td style="border:1px solid #cbd5e1;padding:4px 5px">
                    <strong>${escapeHtml(a.title)}</strong>${a.organization_or_platform ? ` — ${escapeHtml(a.organization_or_platform)}` : ''}
                    ${a.role_or_outcome ? `<div style="font-size:8.5px;color:#334155">${escapeHtml(a.role_or_outcome)}</div>` : ''}
                    ${a.summary ? `<div style="font-size:8.5px;color:#475569;margin-top:1px">${escapeHtml(a.summary.slice(0, 150))}</div>` : ''}
                  </td>
                  <td style="border:1px solid #cbd5e1;padding:4px 5px;font-size:8.5px">
                    ${a.mapped_outcomes.length > 0 ? `<div><strong>${escapeHtml(a.mapped_outcomes.join(', '))}</strong></div>` : ''}
                    ${a.skills_used.length > 0 ? `<div style="color:#475569">${escapeHtml(a.skills_used.join(' · '))}</div>` : ''}
                  </td>
                  <td style="border:1px solid #cbd5e1;padding:4px 5px;text-align:center;font-size:8px">
                    <span style="padding:2px 5px;border-radius:99px;${badgeStyle}">${a.verification_status === 'VERIFIED' ? 'INSTITUTION VERIFIED' : 'SELF-DECLARED'}</span>
                  </td>
                </tr>`
              })
              .join('')}
          </tbody>
        </table>`

  const trajHtml =
    trajectory.length > 0
      ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px">
          ${trajectory
            .map(
              (t) =>
                `<span style="border:1px solid #cbd5e1;border-radius:6px;padding:3px 7px;font-size:9px;background:#f8fafc"><strong>S${t.semester_number || '?'}</strong> (${escapeHtml(t.cycle_code)}): <strong>${Number(t.sgpa).toFixed(2)}</strong></span>`
            )
            .join('')}
        </div>`
      : ''

  const linksLine = [
    cp?.github_url ? `GitHub: ${cp.github_url}` : null,
    cp?.linkedin_url ? `LinkedIn: ${cp.linkedin_url}` : null,
    cp?.portfolio_url ? `Portfolio: ${cp.portfolio_url}` : null,
  ]
    .filter(Boolean)
    .join('  |  ')

  openBrandedPrintWindow({
    title: `Verified_CO_PO_Talent_Sheet_${stu.registration_number}`,
    landscape: false,
    branding,
    bodyHtml: `
      ${renderBrandedHeaderHtml(
        branding,
        'INSTITUTION-VERIFIED CO–PO COMPETENCY & CAREER TALENT SHEET',
        `${stu.registration_number} · ${stu.program_name} · Semester ${stu.current_sem}`
      )}
      <div style="margin:8px 0;padding:9px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;display:flex;justify-content:space-between;align-items:center;gap:12px">
        <div style="display:flex;align-items:center;gap:10px">
          ${
            photoUrl
              ? `<img src="${escapeHtml(photoUrl)}" style="width:52px;height:64px;object-fit:cover;object-position:top;border-radius:6px;border:1px solid #cbd5e1" alt="" />`
              : ''
          }
          <div style="font-size:10px">
            <div style="font-size:14px;font-weight:800;color:#0f172a">${escapeHtml(stu.full_name)}</div>
            ${cp?.headline ? `<div style="font-weight:700;color:#312e81;margin-top:1px">${escapeHtml(cp.headline)}</div>` : ''}
            <div style="color:#334155;margin-top:2px">
              <strong>USN:</strong> ${escapeHtml(stu.registration_number)} &nbsp;|&nbsp;
              <strong>Program:</strong> ${escapeHtml(stu.program_code)} (Sem ${stu.current_sem}${stu.section_name ? ` · Sec ${escapeHtml(stu.section_name)}` : ''})
            </div>
            <div style="color:#475569;margin-top:1px">
              ${escapeHtml(stu.email || 'Email N/A')}${stu.phone ? ` &nbsp;|&nbsp; ${escapeHtml(stu.phone)}` : ''}
            </div>
            ${linksLine ? `<div style="color:#4338ca;font-size:8.5px;margin-top:2px">${escapeHtml(linksLine)}</div>` : ''}
          </div>
        </div>
        <div style="text-align:right;font-size:10px;white-space:nowrap;border-left:1px solid #cbd5e1;padding-left:10px">
          <div style="font-size:16px;font-weight:900;color:#1e1b4b">${acad.cgpa > 0 ? acad.cgpa.toFixed(2) : '—'} <span style="font-size:9px;font-weight:600;color:#475569">CGPA</span></div>
          <div><strong>Active Backlogs:</strong> ${acad.active_backlogs}</div>
          <div><strong>Courses Passed:</strong> ${acad.passed_courses}</div>
          <div><strong>Verified Proofs:</strong> ${achievements.filter((a) => a.verification_status === 'VERIFIED').length} / ${achievements.length}</div>
        </div>
      </div>

      ${
        cp?.skills && cp.skills.length > 0
          ? `<div style="margin:6px 0 8px;font-size:9.5px"><strong>Core Technical Skills:</strong> ${cp.skills.map((s) => `<span style="display:inline-block;background:#eef2ff;color:#312e81;border:1px solid #c7d2fe;border-radius:4px;padding:1px 6px;margin:1px 3px 1px 0;font-weight:700;font-size:8.5px">${escapeHtml(s)}</span>`).join('')}</div>`
          : ''
      }

      <h3 style="margin:10px 0 5px;font-size:10.5px;text-transform:uppercase;color:#1e1b4b;border-bottom:1px solid #e2e8f0;padding-bottom:2px">
        Verified CO–PO &amp; PSO Competency Profile (Auto-Computed from Coursework &amp; Verified Evidence)
      </h3>
      ${poBarsHtml}

      <h3 style="margin:12px 0 5px;font-size:10.5px;text-transform:uppercase;color:#1e1b4b;border-bottom:1px solid #e2e8f0;padding-bottom:2px">
        Longitudinal Journey Ledger — Projects, Internships, Certifications &amp; Achievements (${achievements.length})
      </h3>
      ${achHtml}

      ${
        trajHtml
          ? `<h3 style="margin:10px 0 4px;font-size:10px;text-transform:uppercase;color:#1e1b4b">Semester Academic Trajectory</h3>${trajHtml}`
          : ''
      }
      <p style="margin-top:14px;font-size:8px;color:#64748b;text-align:center">
        System-generated from verified institutional examination, CO–PO attainment, and mentor-endorsed achievement records.
      </p>
    `,
  })
}
