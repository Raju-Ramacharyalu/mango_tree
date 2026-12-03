import type { ExamBundleScriptItem, ExamCycle, ExamScriptBundle } from '@/types/exams'
import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  renderSignatureBlockHtml,
  signPrivateAssets,
} from '../printBranding'

export async function printBundleEvaluatorSheet(params: {
  institutionId: string
  institutionName: string
  cycle: ExamCycle
  bundle: ExamScriptBundle
  bundleScripts: ExamBundleScriptItem[]
  evaluatorNameInput: string
  includeDecodingKey: boolean
}): Promise<void> {
  const { institutionId, institutionName, cycle, bundle, bundleScripts, evaluatorNameInput, includeDecodingKey } =
    params

  const branding = await fetchInstitutionBranding(institutionId, institutionName)
  const sigs = await signPrivateAssets([branding.coe_signature_path])
  const coeSigUrl = branding.coe_signature_path ? sigs.get(branding.coe_signature_path) : null

  const evalName = evaluatorNameInput.trim() || bundle.evaluator_name || '________________________'
  const titleText = includeDecodingKey
    ? 'COE CONFIDENTIAL CODING & DECODING KEY SHEET'
    : 'BLIND EVALUATOR MARKS ENTRY SHEET'

  const rowsHtml = bundleScripts
    .map(
      (s) => `<tr>
        <td style="text-align:center">${s.script_sequence}</td>
        <td style="font-family:monospace;font-weight:700">${escapeHtml(s.dummy_code)}</td>
        ${
          includeDecodingKey
            ? `<td style="font-family:monospace;font-weight:700">${escapeHtml(s.student_reg_no)}</td><td>${escapeHtml(s.student_name)}</td>`
            : ''
        }
        <td style="text-align:center">${s.see_marks_raw !== null ? s.see_marks_raw : ''}</td>
        <td style="text-align:center">${s.see_marks_scaled !== null ? s.see_marks_scaled : ''}</td>
        <td>${s.is_malpractice ? 'MP' : escapeHtml(s.evaluator_remarks ?? '')}</td>
      </tr>`
    )
    .join('')

  openBrandedPrintWindow({
    title: `${bundle.bundle_code} — ${titleText}`,
    landscape: false,
    branding,
    watermarkMode: 'fixed',
    extraCss: `.meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 16px; background: #f8fafc; border: 1px solid #cbd5e1; padding: 6px 10px; margin-bottom: 10px; font-size: 10.5px; }`,
    bodyHtml: `
      ${renderBrandedHeaderHtml(branding, titleText, `${cycle.name} (${cycle.code})`)}
      <div class="meta-grid">
        <span><strong>Bundle ID:</strong> ${escapeHtml(bundle.bundle_code)}</span>
        <span><strong>Course:</strong> ${escapeHtml(bundle.effective_course_code)} — ${escapeHtml(bundle.course_title)}</span>
        <span><strong>Branch / Level:</strong> ${escapeHtml(bundle.program_code)} (${escapeHtml(bundle.program_level)})${bundle.usn_series_prefix ? ` · Series ${escapeHtml(bundle.usn_series_prefix)}` : ''}</span>
        <span><strong>Script Count:</strong> ${bundleScripts.length} · Max SEE: ${bundle.see_max_marks} (Scaled to ${bundle.see_scale_to})</span>
        <span style="grid-column:span 2"><strong>Evaluator Name:</strong> ${escapeHtml(evalName)}</span>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width:36px">Sl.</th>
            <th style="width:170px">Dummy Script Code</th>
            ${includeDecodingKey ? '<th style="width:115px">USN</th><th>Candidate Name</th>' : ''}
            <th style="width:90px;text-align:center">SEE Marks (/${bundle.see_max_marks})</th>
            <th style="width:90px;text-align:center">Scaled (/${bundle.see_scale_to})</th>
            <th>Remarks</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div class="signatures">
        ${renderSignatureBlockHtml(`Evaluator: ${evalName}`, null)}
        ${renderSignatureBlockHtml('Chief Valuator / Custodian', null)}
        ${renderSignatureBlockHtml('Controller of Examinations (COE)', coeSigUrl)}
      </div>
    `,
  })
}
