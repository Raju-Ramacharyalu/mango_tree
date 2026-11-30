import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  renderWatermarkHtml,
} from '@/modules/exams/printBranding'

export interface ChallanPrintRecord {
  challan_number: string
  usn: string
  student_name: string
  program_code: string
  cycle_code: string | null
  fee_category: string
  ledger_code: string
  application_fee: number
  grade_card_fee: number
  subject_fee: number
  late_fee: number
  total_amount: number
  due_date: string | null
  status: string
  payment_channel: string | null
  payment_reference: string | null
  paid_at: string | null
  course_items_json?: Array<{ course_code?: string; course_title?: string; fee?: number }> | null
  remarks: string | null
  created_at: string
}

export interface PublicPaymentConfig {
  beneficiary_name?: string
  bank_name?: string
  bank_branch?: string
  account_number?: string
  ifsc_code?: string
  upi_vpa?: string
  upi_payee_name?: string
  gateway_payment_link?: string
  instructions_note?: string
}

export function buildUpiDeepLink(cfg: PublicPaymentConfig | null, ch: ChallanPrintRecord): string | null {
  if (!cfg?.upi_vpa?.trim() || ch.total_amount <= 0) return null
  const params = new URLSearchParams({
    pa: cfg.upi_vpa.trim(),
    pn: (cfg.upi_payee_name || cfg.beneficiary_name || 'Exam Fee').slice(0, 40),
    am: String(Number(ch.total_amount).toFixed(2)),
    cu: 'INR',
    tr: ch.challan_number,
    tn: `${ch.usn} ${ch.fee_category} ${ch.challan_number}`.slice(0, 50),
  })
  return `upi://pay?${params.toString()}`
}

export async function printOfficialExamChallanPdf(
  institutionId: string,
  institutionName: string,
  challan: ChallanPrintRecord,
  payCfg: PublicPaymentConfig | null
) {
  const branding = await fetchInstitutionBranding(institutionId, institutionName)
  const upiLink = buildUpiDeepLink(payCfg, challan)
  const qrImgUrl = upiLink
    ? `https://api.qrserver.com/v1/create-qr-code/?size=110x110&data=${encodeURIComponent(upiLink)}`
    : null

  const coursesList = Array.isArray(challan.course_items_json)
    ? challan.course_items_json
        .map((c) => `${c.course_code ?? ''}${c.course_title ? ` (${c.course_title})` : ''}`)
        .filter(Boolean)
        .join(', ')
    : ''

  const renderCopy = (copyLabel: string) => `
    <div style="border:1.5px solid #1e293b;border-radius:6px;padding:12px;margin-bottom:14px;page-break-inside:avoid;position:relative">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #cbd5e1;padding-bottom:6px;margin-bottom:8px">
        <span style="font-size:10px;font-weight:800;letter-spacing:0.6px;background:#1e293b;color:#fff;padding:2px 8px;border-radius:3px">${escapeHtml(copyLabel)}</span>
        <span style="font-size:11px;font-weight:700;font-family:monospace">Challan No: ${escapeHtml(challan.challan_number)}</span>
        <span style="font-size:10px">Date: ${new Date(challan.created_at).toLocaleDateString('en-IN')}</span>
      </div>
      ${renderBrandedHeaderHtml(
        branding,
        `EXAMINATION FEE CHALLAN — ${challan.fee_category}`,
        `${challan.cycle_code ? `Cycle: ${challan.cycle_code} | ` : ''}Ledger Code: ${challan.ledger_code} | Status: ${challan.status}`
      )}
      <div style="display:grid;grid-template-columns:1fr auto;gap:12px;align-items:start;margin-top:8px">
        <div>
          <table style="margin:0;font-size:10.5px">
            <tbody>
              <tr><th style="width:110px">USN / Candidate</th><td><strong style="font-family:monospace">${escapeHtml(challan.usn)}</strong> — ${escapeHtml(challan.student_name)} (${escapeHtml(challan.program_code)})</td></tr>
              ${coursesList ? `<tr><th>Subjects</th><td style="font-size:9.5px">${escapeHtml(coursesList)}</td></tr>` : ''}
              <tr><th>Fee Breakup</th><td>App: ₹${Number(challan.application_fee).toLocaleString('en-IN')} &nbsp;|&nbsp; Grade Card: ₹${Number(challan.grade_card_fee).toLocaleString('en-IN')} &nbsp;|&nbsp; Subjects: ₹${Number(challan.subject_fee).toLocaleString('en-IN')} &nbsp;|&nbsp; Late: ₹${Number(challan.late_fee).toLocaleString('en-IN')}</td></tr>
              <tr><th>Total Payable</th><td><strong style="font-size:13px">₹${Number(challan.total_amount).toLocaleString('en-IN')}/-</strong>${challan.due_date ? ` &nbsp;(Due: ${escapeHtml(challan.due_date)})` : ''}</td></tr>
              ${
                challan.payment_reference
                  ? `<tr><th>Payment Ref</th><td><strong>${escapeHtml(challan.payment_channel || '')}</strong> · UTR/Txn: <strong style="font-family:monospace">${escapeHtml(challan.payment_reference)}</strong></td></tr>`
                  : ''
              }
            </tbody>
          </table>

          ${
            payCfg && (payCfg.account_number || payCfg.upi_vpa)
              ? `<div style="margin-top:6px;padding:6px 8px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:4px;font-size:9.5px;line-height:1.45">
                  <strong>Bank / UPI Payment Details:</strong>
                  ${payCfg.beneficiary_name ? `${escapeHtml(payCfg.beneficiary_name)} · ` : ''}
                  ${payCfg.bank_name ? `${escapeHtml(payCfg.bank_name)}${payCfg.bank_branch ? ` (${escapeHtml(payCfg.bank_branch)})` : ''}` : ''}<br/>
                  ${payCfg.account_number ? `A/c No: <strong style="font-family:monospace">${escapeHtml(payCfg.account_number)}</strong> &nbsp;|&nbsp; IFSC: <strong style="font-family:monospace">${escapeHtml(payCfg.ifsc_code || '')}</strong>` : ''}
                  ${payCfg.upi_vpa ? ` &nbsp;|&nbsp; UPI ID: <strong style="font-family:monospace">${escapeHtml(payCfg.upi_vpa)}</strong>` : ''}
                </div>`
              : ''
          }
        </div>
        ${
          qrImgUrl
            ? `<div style="text-align:center;border:1px solid #cbd5e1;padding:5px;border-radius:4px;background:#fff">
                <img src="${qrImgUrl}" alt="UPI QR" style="width:94px;height:94px;display:block" onerror="this.parentElement.style.display='none'" />
                <div style="font-size:8.5px;font-weight:700;margin-top:2px">Scan &amp; Pay ₹${Number(challan.total_amount)}</div>
              </div>`
            : ''
        }
      </div>
      ${
        payCfg?.instructions_note
          ? `<p style="font-size:9px;color:#475569;margin:6px 0 0 0">${escapeHtml(payCfg.instructions_note)}</p>`
          : ''
      }
      <div style="display:flex;justify-content:space-between;margin-top:22px;font-size:9.5px;font-weight:600">
        <span>Student Signature</span>
        <span>Cashier / Bank Stamp (if Counter)</span>
        <span>Exam Section / Accounts Verification</span>
      </div>
    </div>
  `

  openBrandedPrintWindow({
    title: `Challan_${challan.challan_number}_${challan.usn}`,
    landscape: false,
    branding,
    watermarkMode: 'fixed',
    bodyHtml: `
      ${renderWatermarkHtml(branding, 'per-page')}
      ${renderCopy('STUDENT COPY')}
      <div style="border-top:1px dashed #94a3b8;margin:8px 0;text-align:center;font-size:8.5px;color:#64748b">✂ --- TEAR HERE --- ✂</div>
      ${renderCopy('ACCOUNTS & COE OFFICE COPY')}
    `,
  })
}
