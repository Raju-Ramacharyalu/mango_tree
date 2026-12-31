import { renderQrSvgString } from '@/modules/admissions/qrSvg'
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
    .map((s) => {
      const rowBg = s.is_malpractice
        ? 'background:#fef2f2;color:#991b1b;'
        : s.is_absent
          ? 'background:#e2e8f0;color:#475569;'
          : ''
      const rawCell = s.is_malpractice ? 'MPC' : s.is_absent ? 'ABSENT' : s.see_marks_raw !== null ? s.see_marks_raw : ''
      const scaledCell = s.is_malpractice ? 'MP' : s.is_absent ? 'AB' : s.see_marks_scaled !== null ? s.see_marks_scaled : ''
      const remCell = s.is_malpractice
        ? 'MALPRACTICE'
        : s.is_absent
          ? 'ABSENT'
          : escapeHtml(s.evaluator_remarks ?? '')
      return `<tr style="${rowBg}">
        <td style="text-align:center">${s.script_sequence}</td>
        <td style="font-family:monospace;font-weight:700">${escapeHtml(s.dummy_code)}</td>
        ${
          includeDecodingKey
            ? `<td style="font-family:monospace;font-weight:700">${escapeHtml(s.student_reg_no)}</td><td>${escapeHtml(s.student_name)}</td>`
            : ''
        }
        <td style="text-align:center;font-weight:${s.is_absent || s.is_malpractice ? '700' : '400'}">${rawCell}</td>
        <td style="text-align:center;font-weight:${s.is_absent || s.is_malpractice ? '700' : '400'}">${scaledCell}</td>
        <td>${remCell}</td>
      </tr>`
    })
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


export async function printQrBundleCovers(params: {
  institutionId: string
  institutionName: string
  cycle: ExamCycle
  bundles: ExamScriptBundle[]
  scriptsByBundleId: Map<string, ExamBundleScriptItem[]>
}): Promise<void> {
  const { institutionId, institutionName, cycle, bundles, scriptsByBundleId } = params
  const branding = await fetchInstitutionBranding(institutionId, institutionName)

  const pagesHtml = bundles
    .map((b, idx) => {
      const scripts = scriptsByBundleId.get(b.id) ?? []
      const qrPayload = JSON.stringify({
        bundle_id: b.id,
        bundle_code: b.bundle_code,
        course_code: b.effective_course_code,
        cycle: cycle.code,
      })
      const qrSvg = renderQrSvgString(qrPayload, 145)
      const rows = scripts
        .map((s) => {
          const st = s.is_malpractice ? 'MALPRACTICE' : s.is_absent ? 'ABSENT' : ''
          return `<tr>
            <td style="text-align:center">${s.script_sequence}</td>
            <td style="text-align:center;font-family:monospace;font-weight:800;font-size:13px">${escapeHtml(s.dummy_code)}</td>
            <td style="text-align:center;font-weight:700;color:#991b1b">${escapeHtml(st)}</td>
          </tr>`
        })
        .join('')

      return `<div class="cover-page" style="${idx > 0 ? 'page-break-before:always;' : ''}">
        ${renderBrandedHeaderHtml(branding, 'EVALUATION BUNDLE ENVELOPE COVER (SECURED — NO USNs)', `${cycle.name} (${cycle.code})`)}
        <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;border:1.5px solid #334155;border-radius:6px;padding:10px 14px;margin-bottom:12px;background:#f8fafc">
          <div style="flex:1;font-size:11.5px;line-height:1.65">
            <div><strong>Bundle Code:</strong> <span style="font-family:monospace;font-size:13px">${escapeHtml(b.bundle_code)}</span></div>
            <div><strong>Course:</strong> ${escapeHtml(b.effective_course_code)} — ${escapeHtml(b.course_title)}</div>
            <div><strong>Branch / Level:</strong> ${escapeHtml(b.program_code)} (${escapeHtml(b.program_level)})${b.usn_series_prefix ? ` · Series ${escapeHtml(b.usn_series_prefix)}` : ''}</div>
            <div><strong>Total Scripts Inside:</strong> ${scripts.length} Booklet(s) · Max SEE: ${b.see_max_marks} (Scale ${b.see_scale_to})</div>
          </div>
          <div style="text-align:center">
            <div style="display:inline-block;padding:4px;background:#fff;border:1px solid #cbd5e1;border-radius:6px">${qrSvg}</div>
            <div style="font-family:monospace;font-size:10px;font-weight:700;margin-top:2px">${escapeHtml(b.bundle_code)}</div>
          </div>
        </div>
        <p style="font-size:10.5px;margin:0 0 8px 0"><strong>COE INSTRUCTIONS:</strong> Mask candidate USNs and hand-write the exact short <strong>Dummy ID</strong> below on each physical answer booklet before sealing this envelope.</p>
        <table>
          <thead>
            <tr>
              <th style="width:55px;text-align:center">Sl. No.</th>
              <th style="text-align:center">Dummy ID to Write on Booklet</th>
              <th style="width:160px;text-align:center">Status (Absent / MP)</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
        <p style="font-size:10.5px;margin-top:12px"><strong>EVALUATOR INSTRUCTIONS:</strong> Open the locked Excel file matching <code>${escapeHtml(b.bundle_code)}</code>, enter question-wise marks in the yellow cells only, type your Evaluator Name at the bottom, save, and return the Excel file + signed Print sheet to COE.</p>
      </div>`
    })
    .join('')

  openBrandedPrintWindow({
    title: `QR_Envelope_Covers_${cycle.code}`,
    landscape: false,
    branding,
    watermarkMode: 'fixed',
    bodyHtml: pagesHtml,
  })
}
