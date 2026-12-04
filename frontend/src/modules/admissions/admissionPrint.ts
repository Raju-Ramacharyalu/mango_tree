import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  renderWatermarkHtml,
} from '@/modules/exams/printBranding'
import type { AdmissionApplicationRow, AdmissionFeeReceiptRow, GroupInstitutionOption } from './types'

export async function printAdmissionReceiptPdf(params: {
  application: AdmissionApplicationRow
  receipt: AdmissionFeeReceiptRow
  institution: GroupInstitutionOption | undefined
  programLabel: string
}): Promise<void> {
  const { application, receipt, institution, programLabel } = params
  const instName = institution?.name ?? 'Institution'
  const branding = await fetchInstitutionBranding(application.target_institution_id, instName)

  openBrandedPrintWindow({
    title: `${receipt.receipt_no}_${application.application_no}`,
    landscape: false,
    branding,
    watermarkMode: 'fixed',
    bodyHtml: `
      ${renderWatermarkHtml(branding, 'per-page')}
      ${renderBrandedHeaderHtml(
        branding,
        'ADMISSIONS PROSPECTUS / APPLICATION FEE RECEIPT',
        `Academic Year ${application.academic_year} · ${institution?.university_affiliation ?? institution?.institution_type ?? ''}`
      )}
      <div class="meta">
        <span><strong>Receipt No:</strong> ${escapeHtml(receipt.receipt_no)}</span>
        <span><strong>Application No:</strong> ${escapeHtml(application.application_no)}</span>
        <span><strong>Date:</strong> ${escapeHtml(receipt.received_at.slice(0, 10))}</span>
      </div>
      <table>
        <tbody>
          <tr><th style="width:180px">Applicant Name</th><td><strong>${escapeHtml(application.full_name)}</strong></td></tr>
          <tr><th>Target College</th><td>${escapeHtml(instName)} (${escapeHtml(institution?.code ?? '')})</td></tr>
          <tr><th>Program &amp; Quota</th><td>${escapeHtml(programLabel)} · ${escapeHtml(application.admission_quota)} (${escapeHtml(application.entry_type)})</td></tr>
          <tr><th>Mobile / Email</th><td>${escapeHtml(application.phone)}${application.email ? ` · ${escapeHtml(application.email)}` : ''}</td></tr>
          <tr><th>Fee Head</th><td>${escapeHtml(receipt.fee_head.replace(/_/g, ' '))}</td></tr>
          <tr><th>Payment Mode &amp; Ref</th><td>${escapeHtml(receipt.payment_mode)}${receipt.payment_reference ? ` · Ref: ${escapeHtml(receipt.payment_reference)}` : ''}</td></tr>
          <tr><th>Amount Received</th><td style="font-size:13px;font-weight:700">₹${Number(receipt.amount).toLocaleString('en-IN')}</td></tr>
          ${application.admitted_temp_id ? `<tr><th>Assigned Temp ID</th><td style="font-family:monospace;font-weight:700">${escapeHtml(application.admitted_temp_id)}</td></tr>` : ''}
        </tbody>
      </table>
      <div class="signatures" style="margin-top:42px">
        <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Applicant / Parent Signature</span></div>
        <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Admissions Counselor<br/><small>${escapeHtml(receipt.collected_by_name ?? '')}</small></span></div>
        <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Accounts / Admissions Head</span></div>
      </div>
    `,
  })
}
