import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  signPrivateAssets,
} from '@/modules/exams/printBranding'
import {
  AUDIENCE_LABELS,
  CIRCULAR_DOC_LABELS,
  type PrincipalCircularRow,
} from './principalDeskHelpers'

export async function printPrincipalCircularPdf(params: {
  institutionId: string
  institutionName: string
  circular: PrincipalCircularRow
}): Promise<void> {
  const { institutionId, institutionName, circular: c } = params
  const branding = await fetchInstitutionBranding(institutionId, institutionName)

  let sigUrl: string | null = null
  if (c.include_signature && branding.principal_signature_path) {
    const map = await signPrivateAssets([branding.principal_signature_path], 300)
    sigUrl = map.get(branding.principal_signature_path) ?? null
  }

  const bodyParagraphs = c.body_text
    .split(/\n{2,}/)
    .map(
      (para) =>
        `<p style="margin:0 0 10px;line-height:1.65;text-align:justify">${escapeHtml(para).replace(/\n/g, '<br/>')}</p>`
    )
    .join('')

  const copyToHtml = c.copy_to_list
    ? `<div style="margin-top:26px;font-size:10.5px;color:#334155">
         <div style="font-weight:700;margin-bottom:4px">Copy to:</div>
         <div style="white-space:pre-line;line-height:1.5">${escapeHtml(c.copy_to_list)}</div>
       </div>`
    : ''

  openBrandedPrintWindow({
    title: c.ref_number.replace(/[^A-Za-z0-9_-]+/g, '_'),
    landscape: false,
    branding,
    bodyHtml: `
      ${renderBrandedHeaderHtml(branding, CIRCULAR_DOC_LABELS[c.doc_type].toUpperCase())}
      <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;margin:14px 0 16px;color:#1e293b">
        <span>Ref: ${escapeHtml(c.ref_number)}</span>
        <span>Date: ${escapeHtml(c.issue_date)}</span>
      </div>
      <div style="margin-bottom:14px;font-size:12px">
        <strong>Sub:</strong> <span style="text-decoration:underline;font-weight:700">${escapeHtml(c.subject)}</span>
      </div>
      <div style="margin-bottom:8px;font-size:10.5px;color:#475569">
        <strong>To:</strong> ${escapeHtml(AUDIENCE_LABELS[c.target_audience])}
      </div>
      <div style="margin-top:14px;font-size:11.5px;color:#0f172a">
        ${bodyParagraphs}
      </div>
      <div style="margin-top:36px;display:flex;justify-content:flex-end">
        <div style="text-align:center;min-width:160px">
          <div style="height:48px;display:flex;align-items:flex-end;justify-content:center;margin-bottom:4px">
            ${sigUrl ? `<img src="${escapeHtml(sigUrl)}" style="max-height:44px;max-width:140px;object-fit:contain" alt="" />` : ''}
          </div>
          <div style="border-top:1px solid #334155;padding-top:4px;font-size:11px;font-weight:800">${escapeHtml(c.signatory_label || 'Principal')}</div>
          <div style="font-size:9.5px;color:#475569">${escapeHtml(branding.short_name || branding.name)}</div>
        </div>
      </div>
      ${copyToHtml}
    `,
  })
}
